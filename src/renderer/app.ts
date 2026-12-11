import type { Api, DeviceInfo, EngineConfig, EngineStats, LibraryVoice, ModelStatus } from '../shared/ipc';
import { SAMPLE_RATE } from '../shared/ipc';
import { FxChain, fxDefaults, type FxState } from './fx';
import { applyStatic, detectLang, setLang, t, type Key, type Lang } from './i18n';

declare const vc: Api;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- settings (persisted between launches) ----------
interface Settings {
  active: string;                       // id of the selected library voice, or 'original'
  inDev: string; outDev: string; monitor: boolean; monDev: string; monVol: number;
  gin: number; gout: number; ns: boolean; ec: boolean;
  cfg: EngineConfig; device: string; threads: number; fx: FxState; lang: Lang;
}
const defaults: Settings = {
  active: 'original', inDev: '', outDev: '', monitor: false, monDev: '', monVol: 100, gin: 100, gout: 100, ns: true, ec: false,
  cfg: { pitch: 0, chunkMs: 200, indexRate: 0 }, device: '', threads: 0, fx: { ...fxDefaults }, lang: detectLang(),
};
const S: Settings = { ...defaults, ...JSON.parse(localStorage.getItem('resona') ?? '{}') };
delete (S as unknown as { voices?: unknown }).voices; // older versions kept the voice list here; it now lives in the library
S.fx = { ...fxDefaults, ...S.fx };
const CHUNKS = [100, 150, 200, 300, 450, 600, 800, 1200]; // the last two are only ever chosen by the automatic back-off
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
S.cfg = { pitch: clamp(Math.round(Number(S.cfg.pitch)) || 0, -24, 24), chunkMs: CHUNKS.includes(S.cfg.chunkMs) ? S.cfg.chunkMs : 200, indexRate: clamp(Number(S.cfg.indexRate) || 0, 0, 1) }; // also drops keys left by older versions
const save = () => localStorage.setItem('resona', JSON.stringify(S));

// ---------- helpers ----------
let toastTimer = 0;
function toast(msg: string, err = false) {
  const t = $('toast'); t.textContent = msg; t.className = `toast show${err ? ' err' : ''}`;
  clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.classList.remove('show'), 3400);
}
function fillRange(el: HTMLInputElement) {
  const p = ((+el.value - +el.min) / (+el.max - +el.min)) * 100;
  const zero = +el.min < 0 ? 50 : 0; // bipolar sliders fill from the centre
  el.style.setProperty('--a', `${Math.min(p, zero)}%`); el.style.setProperty('--b', `${Math.max(p, zero)}%`);
}
function seg(id: string, value: string, on: (v: string) => void) {
  const box = $(id);
  const mark = (v: string) => box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  mark(value);
  box.onclick = (e) => { const b = (e.target as HTMLElement).closest('button'); if (b?.dataset.v) { mark(b.dataset.v); on(b.dataset.v); } };
  return mark;
}
/** Binds a slider; returns a function that moves it from code without triggering the change handler. */
function bindRange(el: HTMLInputElement, out: HTMLElement, fmt: (v: number) => string, get: () => number, set: (v: number) => void): (v: number) => void {
  el.value = String(get()); out.textContent = fmt(get()); fillRange(el);
  el.oninput = () => { set(+el.value); out.textContent = fmt(+el.value); fillRange(el); save(); };
  return (v) => { el.value = String(v); out.textContent = fmt(v); fillRange(el); };
}
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e;
}

// ---------- navigation ----------
let page: 'studio' | 'fx' | 'engine' | 'guide' = 'studio';
const refreshTitle = () => { $('page-title').textContent = t(`title.${page}` as Key); };
document.querySelectorAll<HTMLButtonElement>('.nav').forEach(b => b.onclick = () => {
  document.querySelectorAll('.nav').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === `page-${b.dataset.page}`));
  page = b.dataset.page as typeof page; refreshTitle();
});

// ---------- engine ----------
let setChunk: (ms: number) => void = () => {};
let pushTimer = 0;
const pushCfg = () => { clearTimeout(pushTimer); pushTimer = window.setTimeout(() => void vc.configure(S.cfg), 60); };
let devices: DeviceInfo[] = [];
const bench = new Map<string, { ms: number } | { error: string }>();

const vendorHue: Record<string, number> = { amd: 5, nvidia: 135, intel: 205, cpu: 265, other: 40 };
const vendorTag: Record<string, string> = { amd: 'AMD', nvidia: 'NVIDIA', intel: 'INTEL', cpu: 'CPU', other: 'GPU' };

function renderDevices() {
  const grid = $('dev-grid'); grid.replaceChildren();
  const times = [...bench.values()].filter((r): r is { ms: number } => 'ms' in r).map(r => r.ms);
  const worst = Math.max(...times, 1);
  for (const d of devices) {
    const card = h('div', `dev${d.id === S.device ? ' on' : ''}`); card.style.setProperty('--h', String(vendorHue[d.vendor]));
    const top = h('div', 'dev-top'); top.append(h('span', 'badge', d.kind === 'gpu' ? `${vendorTag[d.vendor]} · ${t('dev.gpu')}` : t('dev.cpu')), h('span', 'radio'));
    const sel = h('div', 'dev-bench'); const res = h('div', 'res'); const btn = h('button', 'btn', t('eng.test'));
    const r = bench.get(d.id);
    if (r && 'ms' in r) { res.append(t('bench.label'), h('b', '', `${r.ms.toFixed(1)} ${t('ms')}`)); const bar = h('div', 'rbar'), i = h('i'); i.style.width = `${Math.max(6, 100 - (r.ms / worst) * 94)}%`; bar.append(i); res.append(bar); }
    else if (r) { res.classList.add('err'); res.textContent = t('bench.fail', { e: r.error.slice(0, 90) }); }
    else res.textContent = t('bench.none');
    btn.onclick = (e) => { e.stopPropagation(); void runBench(d, btn); };
    sel.append(res, btn);
    const detail = d.kind === 'gpu' ? t('dev.dml', { i: d.adapter ?? 0, d: d.driver ?? '?' }) : t('dev.threads', { n: d.threads ?? 0 });
    card.append(top, h('b', '', d.name), h('small', '', detail), sel);
    card.onclick = () => void chooseDevice(d.id);
    grid.append(card);
  }
}
async function runBench(d: DeviceInfo, btn?: HTMLButtonElement) {
  if (btn) { btn.disabled = true; btn.textContent = '…'; }
  bench.set(d.id, await vc.benchmark(d.id, S.threads)); renderDevices();
}
$('bench-all').onclick = async () => {
  const b = $<HTMLButtonElement>('bench-all'); b.disabled = true;
  for (const d of devices) await runBench(d);
  b.disabled = false;
  const ok = devices.filter(d => { const r = bench.get(d.id); return r && 'ms' in r; })
    .sort((a, b2) => (bench.get(a.id) as { ms: number }).ms - (bench.get(b2.id) as { ms: number }).ms);
  if (ok[0]) toast(t('bench.fastest', { n: ok[0].name }));
};
async function chooseDevice(id: string) {
  S.device = id; save(); renderDevices();
  const info = await vc.selectDevice({ device: S.device, threads: S.threads });
  showEngine(info.deviceName);
  if (id === 'cpu' && S.cfg.chunkMs < 600) { setChunk(600); toast(t('toast.cpuChunk', { n: 600 })); }
  else toast(t('toast.engine', { n: info.deviceName }));
}
let engineShort = '';
function showEngine(name: string) {
  const short = name.replace(/\(R\)|\(TM\)|Graphics|Processor/g, '').replace(/\s+/g, ' ').trim();
  engineShort = short; $('pill-engine').classList.add('ok'); $('pill-engine').lastElementChild!.textContent = short;
  $('t-dev').textContent = short; $('t-dev').title = name;
}

// ---------- effects ----------
interface FxDef { key: keyof FxState; icon: string; id: string; hue: number; max?: number; min?: number; bool?: boolean; db?: boolean }
const FX: FxDef[] = [
  { key: 'reverb', icon: '🏛', id: 'reverb', hue: 265 },
  { key: 'echo', icon: '🌊', id: 'echo', hue: 195 },
  { key: 'robot', icon: '🤖', id: 'robot', hue: 150 },
  { key: 'radio', icon: '📻', id: 'radio', hue: 35, bool: true },
  { key: 'bass', icon: '🔊', id: 'bass', hue: 5, min: -12, max: 12, db: true },
  { key: 'bright', icon: '✨', id: 'bright', hue: 320, min: -12, max: 12, db: true },
];
let fxChain: FxChain | null = null;
const FX_PRESETS: { id: string; fx: FxState }[] = [
  { id: 'none', fx: { ...fxDefaults } },
  { id: 'hall', fx: { ...fxDefaults, reverb: 55, bright: 2 } },
  { id: 'radio', fx: { ...fxDefaults, radio: true, bright: 3 } },
  { id: 'demon', fx: { ...fxDefaults, robot: 35, bass: 9, reverb: 25 } },
  { id: 'space', fx: { ...fxDefaults, echo: 55, reverb: 60, bright: 4 } },
  { id: 'robot', fx: { ...fxDefaults, robot: 80 } },
];
const sameFx = (x: FxState, y: FxState) => (Object.keys(x) as (keyof FxState)[]).every(k => x[k] === y[k]);
function renderFxPresets() {
  const box = $('fx-presets'); box.replaceChildren();
  for (const p of FX_PRESETS) {
    const b = h('button', sameFx(S.fx, p.fx) ? 'on' : '', t(`fxp.${p.id}` as Key));
    b.onclick = () => { S.fx = { ...p.fx }; save(); fxChain?.set(S.fx); renderFx(); };
    box.append(b);
  }
}
function renderFx() {
  renderFxPresets();
  const grid = $('fx-grid'); grid.replaceChildren();
  for (const f of FX) {
    const card = h('div', 'fx'); card.style.setProperty('--h', String(f.hue));
    const top = h('div', 'fx-top'); const ic = h('div', 'fx-ic', f.icon);
    const tt = h('div'); tt.append(h('b', '', t(`fx.${f.id}` as Key)), h('small', '', t(`fx.${f.id}.d` as Key)));
    const sw = h('label', 'switch'); const cb = h('input'); cb.type = 'checkbox'; sw.append(cb, h('i'));
    top.append(ic, tt, sw); card.append(top);
    const refresh = () => { const v = S.fx[f.key]; card.classList.toggle('on', f.bool ? !!v : (f.min !== undefined ? v !== 0 : +v > 0)); };
    if (f.bool) {
      cb.checked = !!S.fx[f.key];
      cb.onchange = () => { (S.fx[f.key] as boolean) = cb.checked; apply(); };
    } else {
      const lab = h('label', 'slider'); const out = h('output'); const inp = h('input'); inp.type = 'range';
      inp.min = String(f.min ?? 0); inp.max = String(f.max ?? 100); inp.step = '1';
      lab.append(h('span', '', t('fx.intensity')), out, inp); card.append(lab);
      const fmt = (v: number) => `${v > 0 && f.min !== undefined ? '+' : ''}${v}${f.db ? t('db') : '%'}`;
      bindRange(inp, out, fmt, () => S.fx[f.key] as number, v => { (S.fx[f.key] as number) = v; cb.checked = f.min !== undefined ? v !== 0 : v > 0; apply(); });
      cb.checked = f.min !== undefined ? S.fx[f.key] !== 0 : +S.fx[f.key] > 0;
      cb.onchange = () => { const v = cb.checked ? (f.min !== undefined ? 6 : 50) : 0; inp.value = String(v); inp.dispatchEvent(new Event('input')); };
    }
    const apply = () => { refresh(); save(); fxChain?.set(S.fx); };
    refresh(); grid.append(card);
  }
}

// ---------- audio graph ----------
let ctx: AudioContext | null = null;
let stream: MediaStream | null = null;
let inGain: GainNode, outGain: GainNode;
let anIn: AnalyserNode | undefined, anOut: AnalyserNode | undefined; // undefined until the graph is fully built (start() awaits the microphone first)
let playNode: AudioWorkletNode | null = null;
const sinkable = (c: AudioContext) => c as AudioContext & { setSinkId(id: string): Promise<void> };

async function start() {
  ctx = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: 'interactive' });
  if (S.outDev) await sinkable(ctx).setSinkId(S.outDev);
  await ctx.audioWorklet.addModule('worklet.js');
  stream = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: S.inDev ? { exact: S.inDev } : undefined, echoCancellation: S.ec, noiseSuppression: S.ns, autoGainControl: false, channelCount: 1 },
  });
  const cap = new AudioWorkletNode(ctx, 'capture'), play = new AudioWorkletNode(ctx, 'play');
  inGain = ctx.createGain(); outGain = ctx.createGain();
  const aIn = ctx.createAnalyser(), aOut = ctx.createAnalyser(); aIn.fftSize = aOut.fftSize = 1024;
  aOut.smoothingTimeConstant = 0.78;
  fxChain = new FxChain(ctx); fxChain.set(S.fx);
  ctx.createMediaStreamSource(stream).connect(inGain);
  inGain.connect(aIn); inGain.connect(cap);
  play.connect(fxChain.input); fxChain.output.connect(outGain); fxChain.output.connect(aOut); outGain.connect(ctx.destination); // the visualiser shows the voice even when the volume is turned down
  applyGains();
  anIn = aIn; anOut = aOut; // publish only now that every node exists
  playNode = play; margin = -1;
  void applyMonitor(); renderGuide();
  cap.port.onmessage = (e: MessageEvent<Float32Array>) => vc.pushAudio(e.data); // fire and forget: the engine never blocks the audio thread
}
function stop() { teardownMonitor(); stream?.getTracks().forEach(t => t.stop()); void ctx?.close(); ctx = null; stream = null; fxChain = null; playNode = null; anIn = anOut = undefined; void vc.reset(); renderGuide(); }
vc.onAudio(pcm => playNode?.port.postMessage(pcm));
let margin = -1; // playback safety margin last sent to the worklet (ms)
function applyGains() { if (ctx) { inGain.gain.value = S.gin / 100; outGain.gain.value = S.gout / 100; } }

const orb = $('toggle');
const setRunning = (on: boolean) => {
  orb.setAttribute('aria-pressed', String(on));
  $('orb-icon').setAttribute('d', on ? 'M7 6h4v12H7zM13 6h4v12h-4z' : 'M8 5v14l11-7z');
  $('state').textContent = on ? t('state.live') : t('state.idle');
};
async function toggle() {
  try { if (ctx) { stop(); setRunning(false); } else { await start(); setRunning(true); } }
  catch (e) { stop(); setRunning(false); toast(t('toast.audioFail', { e: (e as Error).message }), true); }
}
orb.onclick = () => void toggle();
vc.onToggle(() => void toggle());

// ---------- visualiser ----------
const cv = $<HTMLCanvasElement>('viz'); const g = cv.getContext('2d')!;
const freq = new Uint8Array(512), tdata = new Uint8Array(1024);
const level = (an: AnalyserNode | undefined) => {
  if (!ctx || !an) return 0;
  an.getByteTimeDomainData(tdata);
  let m = 0; for (let i = 0; i < tdata.length; i++) m = Math.max(m, Math.abs(tdata[i] - 128));
  return Math.min(1, (m / 128) * 1.6);
};
let phase = 0, glow = 0;
function frame() {
  requestAnimationFrame(frame); // schedule first: one bad frame must never stop the loop
  const W = cv.width, C = W / 2, N = 120, r0 = 132;
  g.clearRect(0, 0, W, W);
  const live = !!(ctx && anOut); if (live) anOut!.getByteFrequencyData(freq);
  phase += 0.012;
  const lv = level(anOut); glow += (lv - glow) * 0.15;
  const halo = g.createRadialGradient(C, C, r0 * 0.6, C, C, r0 + 190);
  halo.addColorStop(0, `rgba(139,92,246,${0.18 + glow * 0.5})`); halo.addColorStop(1, 'rgba(34,211,238,0)');
  g.fillStyle = halo; g.fillRect(0, 0, W, W);
  g.lineCap = 'round'; g.lineWidth = 5;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 - Math.PI / 2;
    const k = i < N / 2 ? i : N - i;           // mirrored: left and right halves are identical
    const v = live ? freq[2 + Math.floor(k * 3.2)] / 255 : 0.07 + 0.05 * Math.sin(phase * 5 + k * 0.4);
    const len = 6 + v * 118 * (0.7 + (1 - k / (N / 2)) * 0.6);
    const hue = 190 + (k / (N / 2)) * 90;
    g.strokeStyle = `hsla(${hue},90%,${58 + v * 15}%,${0.45 + v * 0.55})`;
    g.beginPath(); g.moveTo(C + Math.cos(a) * (r0 + 8), C + Math.sin(a) * (r0 + 8));
    g.lineTo(C + Math.cos(a) * (r0 + 8 + len), C + Math.sin(a) * (r0 + 8 + len)); g.stroke();
  }
  const mi = $('m-in'), mo = $('m-out');
  mi.style.width = `${level(anIn) * 100}%`; mo.style.width = `${lv * 100}%`;
}
let stats: EngineStats | null = null;
function renderStats() {
  const s = stats, load = $('t-load');
  const converting = !!(ctx && s?.active && s.stepMs > 0);
  // end-to-end estimate: wait for a block + look-ahead, convert it, then the playback safety margin
  const lat = !ctx ? 0 : s?.active ? Math.round(s.latencyMs + s.stepMs + Math.max(margin, 40)) : 40;
  $('pill-latency').textContent = ctx ? `≈ ${lat} ${t('ms')}` : `— ${t('ms')}`;
  $('t-lat').textContent = ctx ? `≈ ${lat} ${t('ms')}` : '—';
  load.className = converting ? (s!.rtf > 0.95 ? 'bad' : s!.rtf > 0.7 ? 'warn' : '') : '';
  load.textContent = converting ? `${Math.round(s!.rtf * 100)}%` : '—';
}
vc.onStats(s => {
  stats = s;
  if (s.active && s.stepMs > 0) { // jitter in step time is what the playback margin has to absorb
    const want = Math.min(150, Math.max(40, Math.round(s.maxMs - s.stepMs + 30)));
    if (Math.abs(want - margin) > 10) { margin = want; playNode?.port.postMessage({ margin }); }
  }
  renderStats();
});
setInterval(renderStats, 400);

// ---------- voices (the library lives in the main process; this is its view) ----------
let library: LibraryVoice[] = [];
const activeVoice = (): LibraryVoice | null => library.find(v => v.id === S.active) ?? null; // null = Original
const hue = (id: string) => { let x = 0; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x % 360; };
const vname = (v: LibraryVoice | null) => (v ? v.name : t('now.original'));
const vkind = (v: LibraryVoice | null) => {
  if (!v) return t('now.passthrough');
  const model = v.rate ? t('voice.rate', { v: v.version ?? '', khz: +(v.rate / 1000).toFixed(1) }) : t('voice.kind', { v: v.version ?? '' });
  return [model.replace('RVC  ', 'RVC '), v.index ? t('voice.idx') : ''].filter(Boolean).join(' · ');
};
function avatar(v: LibraryVoice | null): HTMLElement {
  const a = h('div', 'avatar');
  if (v?.icon) { const img = h('img'); img.src = v.icon; img.alt = ''; a.append(img); }
  else { a.textContent = v ? v.name.charAt(0).toUpperCase() : '●'; a.style.setProperty('--h', String(v ? hue(v.id) : 220)); }
  return a;
}
function replaceInLibrary(u: LibraryVoice) { library = library.map(v => (v.id === u.id ? u : v)); }

function renderVoices() {
  const list = $('voice-list'); list.replaceChildren();
  for (const v of [null, ...library]) {
    const el = h('div', `voice${(v?.id ?? 'original') === S.active ? ' on' : ''}`);
    const meta = h('div', 'meta'); meta.append(h('b', '', vname(v)), h('small', '', vkind(v)));
    el.append(avatar(v), meta);
    el.onclick = () => void selectVoice(v); list.append(el);
  }
}
const cleanError = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
type LoadResult = 'ok' | 'models-missing' | 'error';
const wanted = new Set<string>(); // optional base models that some voice asked for (the v1 feature network)

async function selectVoice(v: LibraryVoice | null): Promise<LoadResult> {
  try {
    if (v) {
      toast(t('toast.loading', { n: v.name }));
      const info = await vc.loadVoice({ path: v.file, index: v.index, name: v.name });
      if (info.sampleRate !== v.rate || info.version !== v.version) { v = await vc.voicesUpdate(v.id, { rate: info.sampleRate, version: info.version }); replaceInLibrary(v); }
      S.cfg.pitch = v.pitch; S.cfg.indexRate = v.index ? v.indexRate : 0; // every voice remembers its own tuning
    } else await vc.unloadVoice();
    S.active = v?.id ?? 'original'; save(); syncControls(); pushCfg(); renderVoices(); refreshNow(); renderVoiceControls();
    if (v) toast(t('toast.ready', { n: v.name }));
    return 'ok';
  } catch (e) {
    const msg = cleanError(e), missing = /^models-missing:([^:]*):/.exec(msg);
    if (missing) { for (const id of missing[1].split(',')) wanted.add(id); await refreshModels(); toast(t('toast.needModels'), true); return 'models-missing'; }
    toast(t('toast.modelFail', { e: msg.replace(/^[a-z-]+: /, '') }), true); return 'error';
  }
}

async function importVoices(paths?: string[]) {
  toast(t('import.working'));
  let res; try { res = paths ? await vc.voicesImport(paths) : await vc.voicesPick(); } catch (e) { toast(t('toast.modelFail', { e: cleanError(e) }), true); return; }
  if (!res) return;
  library = await vc.voicesList(); renderVoices();
  const bad = res.issues, n = res.added.length;
  if (bad.length) toast(t('import.skipped', { n: bad.length, file: bad[0].file.split(/[\\/]/).pop() ?? '', e: bad[0].message }), !n);
  else toast(t('import.added', { n }));
  if (n) await selectVoice(library.find(v => v.id === res.added[0].id) ?? null);
}

// ---------- the selected voice: tuning, picture, name, index ----------
let setPitchUi: (v: number) => void = () => {}, setIndexUi: (v: number) => void = () => {};
function syncControls() { setPitchUi(S.cfg.pitch); setIndexUi(Math.round(S.cfg.indexRate * 100)); syncPresetButtons(); }
let syncPresetButtons: () => void = () => {};
function renderVoiceControls() {
  const v = activeVoice();
  $('voice-actions').hidden = !v;
  $('index-row').classList.toggle('off', !v?.index);
  $<HTMLInputElement>('index').disabled = !v?.index;
  $('index-note').hidden = !v || !!v.index;
}
let rememberTimer = 0;
function rememberTuning() { // write the sliders back to the voice, shortly after the last change
  const v = activeVoice(); if (!v) return;
  clearTimeout(rememberTimer);
  rememberTimer = window.setTimeout(async () => { replaceInLibrary(await vc.voicesUpdate(v.id, { pitch: S.cfg.pitch, indexRate: v.index ? S.cfg.indexRate : v.indexRate })); }, 400);
}

$('v-rename').onclick = () => {
  const v = activeVoice(); if (!v) return;
  const el = $('now-name'); el.contentEditable = 'true'; el.classList.add('editing'); el.focus(); document.getSelection()?.selectAllChildren(el);
  let finished = false;
  const done = async (commit: boolean) => {
    if (finished) return; finished = true;
    el.contentEditable = 'false'; el.classList.remove('editing'); el.onblur = null; el.onkeydown = null;
    const name = (el.textContent ?? '').trim();
    if (commit && name && name !== v.name) replaceInLibrary(await vc.voicesUpdate(v.id, { name }));
    renderVoices(); refreshNow();
  };
  el.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); void done(true); } else if (e.key === 'Escape') void done(false); };
  el.onblur = () => void done(true);
};
$('v-icon').onclick = () => $<HTMLInputElement>('icon-file').click();
$<HTMLInputElement>('icon-file').onchange = async (ev) => {
  const input = ev.target as HTMLInputElement, file = input.files?.[0], v = activeVoice(); input.value = '';
  if (!file || !v) return;
  try {
    const url = await squareIcon(file); replaceInLibrary(await vc.voicesUpdate(v.id, { icon: url })); renderVoices();
  } catch { toast(t('toast.imageFail'), true); }
};
function squareIcon(file: File): Promise<string> { // a centred 128 px square, as a data URL (the page may not load blob: URLs)
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('unreadable'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('not an image'));
      img.onload = () => {
        const s = Math.min(img.width, img.height), c = document.createElement('canvas'); c.width = c.height = 128;
        c.getContext('2d')!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 128, 128); resolve(c.toDataURL('image/png'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
$('v-index').onclick = async () => {
  const v = activeVoice(); if (!v) return;
  try { const u = await vc.voicesAttachIndex(v.id); if (!u) return; replaceInLibrary(u); toast(t('toast.indexAttached')); await selectVoice(u); }
  catch (e) { toast(t('toast.modelFail', { e: cleanError(e) }), true); }
};
$('v-remove').onclick = async () => {
  const v = activeVoice(); if (!v || !confirm(t('voice.confirmRemove', { n: v.name }))) return;
  await selectVoice(null); await vc.voicesRemove(v.id); library = await vc.voicesList(); renderVoices(); toast(t('toast.voiceRemoved'));
};

// ---------- base models (download on demand) ----------
let modelStatus: ModelStatus[] = []; const got = new Map<string, number>();
const neededModels = () => modelStatus.filter(m => !m.present && (!m.optional || wanted.has(m.id)));
async function refreshModels() { modelStatus = await vc.modelsStatus(); renderModels(); }
function renderModels(downloading = false) {
  const missing = neededModels();
  $('models').hidden = missing.length === 0;
  $('models-text').textContent = t('models.need', { mb: Math.round(missing.reduce((n, m) => n + m.size, 0) / 1e6) });
  $('models-go').hidden = downloading; $('models-cancel').hidden = !downloading; $('models-bar').hidden = !downloading;
}
vc.onModelProgress(p => {
  got.set(p.id, p.received);
  const total = neededModels().reduce((n, m) => n + m.size, 0) || 1;
  const done = [...got.values()].reduce((n, v) => n + v, 0), pct = Math.min(100, Math.round((done / total) * 100));
  $('models-fill').style.width = `${pct}%`; $('models-text').textContent = t('models.progress', { pct });
});
$('models-go').onclick = async () => {
  const ids = neededModels().map(m => m.id);
  got.clear(); renderModels(true);
  try {
    await vc.downloadModels(ids); await refreshModels(); toast(t('models.ready'));
    const act = activeVoice(); if (act) await selectVoice(act); // load the voice that was waiting for the models
  } catch (e) { await refreshModels(); const msg = cleanError(e); if (!/abort/i.test(msg)) toast(t('models.failed', { e: msg }), true); }
};
$('models-cancel').onclick = () => void vc.cancelDownload();

// ---------- adding voices: button and drag and drop (files, folders, archives) ----------
$('add-voice').onclick = () => void importVoices();
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drag'); });
addEventListener('dragleave', () => document.body.classList.remove('drag'));
addEventListener('drop', (e) => {
  e.preventDefault(); document.body.classList.remove('drag');
  const paths = [...(e.dataTransfer?.files ?? [])].map(f => vc.pathFor(f)).filter(Boolean);
  if (paths.length) void importVoices(paths);
});

// ---------- audio devices, virtual microphone, monitor ----------
let outputs: MediaDeviceInfo[] = [];
const CABLE = /cable input|vb-audio|hi-?fi cable|voicemeeter.*input|virtual (audio )?cable/i;
const cableDevice = () => outputs.find(d => CABLE.test(d.label));
async function fillAudioDevices() {
  await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(x => x.stop())).catch(() => {});
  const devs = await navigator.mediaDevices.enumerateDevices();
  outputs = devs.filter(d => d.kind === 'audiooutput');
  const fill = (sel: HTMLSelectElement, items: MediaDeviceInfo[], cur: string) => {
    sel.replaceChildren(...items.map(d => new Option(d.label || d.deviceId, d.deviceId)));
    if (cur && [...sel.options].some(o => o.value === cur)) sel.value = cur;
  };
  const si = $<HTMLSelectElement>('in'), so = $<HTMLSelectElement>('out'), sm = $<HTMLSelectElement>('mondev');
  fill(si, devs.filter(d => d.kind === 'audioinput'), S.inDev); fill(so, outputs, S.outDev); fill(sm, outputs, S.monDev);
  S.inDev = si.value; S.outDev = so.value; S.monDev = sm.value;
  si.onchange = () => { S.inDev = si.value; save(); };
  so.onchange = async () => { S.outDev = so.value; save(); if (ctx) await sinkable(ctx).setSinkId(S.outDev); renderCable(); void applyMonitor(); };
  sm.onchange = () => { S.monDev = sm.value; save(); void applyMonitor(); };
  renderCable(); void applyMonitor();
}
navigator.mediaDevices.addEventListener('devicechange', () => void fillAudioDevices()); // e.g. the user just installed the virtual cable

async function useCable() {
  const c = cableDevice(); if (!c) return;
  S.outDev = c.deviceId; $<HTMLSelectElement>('out').value = c.deviceId; save();
  if (ctx) await sinkable(ctx).setSinkId(S.outDev);
  renderCable(); void applyMonitor();
}
function renderCable() {
  const box = $('cable'), c = cableDevice();
  box.replaceChildren(); box.className = 'cable';
  if (!c) {
    box.classList.add('warn'); box.append(h('div', '', t('cable.none')));
    const row = h('div', 'row'), b = h('button', 'btn small', t('cable.how')); b.onclick = () => goToPage('guide'); row.append(b); box.append(row);
  } else if (S.outDev === c.deviceId) { box.classList.add('ok'); box.append(h('div', '', t('cable.ready', { n: c.label.replace(/\s*\(.*\)$/, '') }))); }
  else {
    box.append(h('div', '', t('cable.found', { n: c.label.replace(/\s*\(.*\)$/, '') })));
    const row = h('div', 'row'), b = h('button', 'btn small', t('cable.use')); b.onclick = () => void useCable(); row.append(b); box.append(row);
  }
  renderGuide();
}

// hear yourself: the same signal into a second device, through a media element (an AudioContext has one output only)
let monEl: (HTMLAudioElement & { setSinkId(id: string): Promise<void> }) | null = null, monGain: GainNode | null = null;
function teardownMonitor() {
  try { monGain?.disconnect(); } catch { /* already gone */ }
  monEl?.pause(); if (monEl) monEl.srcObject = null; monEl = null; monGain = null;
}
// the same physical device (the "Default" entry is an alias of the real one, so compare the group too)
function monitorDuplicatesOutput() {
  const o = outputs.find(d => d.deviceId === S.outDev), m = outputs.find(d => d.deviceId === S.monDev);
  return !!o && !!m && (o.deviceId === m.deviceId || (!!o.groupId && o.groupId === m.groupId));
}
async function applyMonitor() {
  teardownMonitor();
  const twin = S.monitor && monitorDuplicatesOutput();
  $('mon-note').hidden = !twin;
  if (twin || !ctx || !fxChain || !S.monitor || !S.monDev) return; // the voice already plays there; a second copy would only double it
  const dest = ctx.createMediaStreamDestination(); monGain = ctx.createGain(); monGain.gain.value = S.monVol / 100;
  fxChain.output.connect(monGain); monGain.connect(dest);
  const el = new Audio() as NonNullable<typeof monEl>; el.srcObject = dest.stream; monEl = el;
  try { await el.setSinkId(S.monDev); await el.play(); } catch (e) { toast(t('toast.audioFail', { e: (e as Error).message }), true); }
}

// ---------- the "Connect" guide ----------
function goToPage(p: typeof page) { document.querySelector<HTMLButtonElement>(`.nav[data-page="${p}"]`)?.click(); }
function renderGuide() {
  const c = cableDevice();
  $('g1').classList.toggle('ok', !!c); $('g2').classList.toggle('ok', !!c && S.outDev === c.deviceId); $('g3').classList.toggle('ok', !!ctx);
  $('g-use').hidden = !c || S.outDev === c.deviceId; $('g-get').hidden = !!c;
}
function renderGuideSteps() {
  const box = $('guide-steps'); box.replaceChildren();
  for (let n = 0; n <= 6; n++) {
    const s = h('div', 'step'); s.append(h('h3', '', t(`guide.s${n}` as Key)));
    for (const line of t(`guide.s${n}b` as Key).split('|')) s.append(h('p', '', line));
    box.append(s);
  }
}
$('g-get').onclick = () => void vc.openLink('vbcable');
$('g-sound').onclick = () => void vc.openLink('sound');
$('g-use').onclick = () => void useCable();

// ---------- language ----------
function refreshNow() {
  const v = activeVoice();
  $('now-name').textContent = vname(v); $('now-sub').textContent = vkind(v);
}
function applyLang() {
  setLang(S.lang); applyStatic();
  $('lang').textContent = S.lang === 'ru' ? 'EN' : 'RU'; // the button shows the language you will switch to
  refreshTitle(); refreshNow(); renderVoices(); renderFx(); renderDevices(); renderModels(); renderCable(); renderGuideSteps(); setRunning(!!ctx);
  document.querySelectorAll<HTMLButtonElement>('#chunk button').forEach(b => { b.textContent = `${b.dataset.v} ${t('ms')}`; });
  $('o-threads').textContent = S.threads === 0 ? t('eng.auto') : String(S.threads);
  $('pill-engine').lastElementChild!.textContent = engineShort || t('pill.loading');
  if (!ctx) $('pill-latency').textContent = `— ${t('ms')}`;
}
$('lang').onclick = () => { S.lang = S.lang === 'ru' ? 'en' : 'ru'; save(); applyLang(); };

// ---------- startup ----------
async function init() {
  bindRange($<HTMLInputElement>('gin'), $('o-gin'), v => `${v}%`, () => S.gin, v => { S.gin = v; applyGains(); });
  bindRange($<HTMLInputElement>('gout'), $('o-gout'), v => `${v}%`, () => S.gout, v => { S.gout = v; applyGains(); });
  bindRange($<HTMLInputElement>('monvol'), $('o-monvol'), v => `${v}%`, () => S.monVol, v => { S.monVol = v; if (monGain) monGain.gain.value = v / 100; });
  setPitchUi = bindRange($<HTMLInputElement>('pitch'), $('o-pitch'), v => (v > 0 ? `+${v}` : String(v)), () => S.cfg.pitch, v => { S.cfg.pitch = v; syncPresetButtons(); pushCfg(); rememberTuning(); });
  setIndexUi = bindRange($<HTMLInputElement>('index'), $('o-index'), v => `${v}%`, () => Math.round(S.cfg.indexRate * 100), v => { S.cfg.indexRate = v / 100; pushCfg(); rememberTuning(); });
  bindRange($<HTMLInputElement>('threads'), $('o-threads'), v => (v === 0 ? t('eng.auto') : String(v)), () => S.threads, v => { S.threads = v; });
  $('threads').onchange = () => void chooseDevice(S.device); // recreate the session with the new thread count
  const modeOf = (v: string) => (['150', '200', '300'].includes(v) ? v : '');
  const markChunk = seg('chunk', String(S.cfg.chunkMs), v => { S.cfg.chunkMs = +v; markMode(modeOf(v)); save(); pushCfg(); });
  const markMode = seg('mode', modeOf(String(S.cfg.chunkMs)), v => { S.cfg.chunkMs = +v; markChunk(v); save(); pushCfg(); });
  setChunk = (ms: number) => { S.cfg.chunkMs = ms; markChunk(String(ms)); markMode(modeOf(String(ms))); save(); pushCfg(); };
  vc.onNotice(n => { if (n.kind === 'chunk-raised') { S.cfg.chunkMs = n.to; markChunk(String(n.to)); markMode(modeOf(String(n.to))); save(); toast(t('toast.chunkRaised', { from: n.from, to: n.to })); } });
  for (const key of ['ns', 'ec'] as const) {
    const el = $<HTMLInputElement>(key); el.checked = S[key];
    el.onchange = () => { S[key] = el.checked; save(); if (ctx) toast(t('toast.restart')); };
  }
  const mon = $<HTMLInputElement>('monitor'); mon.checked = S.monitor; $('monitor-box').hidden = !S.monitor;
  mon.onchange = () => { S.monitor = mon.checked; $('monitor-box').hidden = !S.monitor; save(); void applyMonitor(); };
  syncPresetButtons = () => document.querySelectorAll<HTMLButtonElement>('#presets button').forEach(b => b.classList.toggle('on', +(b.dataset.p ?? 0) === S.cfg.pitch));
  $('presets').onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    const p = $<HTMLInputElement>('pitch'); p.value = b.dataset.p ?? '0'; p.dispatchEvent(new Event('input'));
  };
  syncPresetButtons(); applyLang();

  library = await vc.voicesList(); renderVoices();
  devices = await vc.listDevices();
  if (!devices.some(d => d.id === S.device)) S.device = (devices.find(d => d.kind === 'gpu') ?? devices[0]).id;
  renderDevices(); await chooseDevice(S.device);
  await fillAudioDevices(); pushCfg(); await refreshModels();
  const act = activeVoice();
  // a saved voice that cannot be loaded (deleted, unsupported) must not stay selected while audio passes through unprocessed
  if ((await selectVoice(act)) === 'error') { S.active = 'original'; save(); renderVoices(); refreshNow(); renderVoiceControls(); }
  renderVoiceControls(); renderGuide();
  requestAnimationFrame(frame);
}
void init();
