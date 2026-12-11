import type { Api, DeviceInfo, EngineConfig, F0Method } from '../shared/ipc';
import { SAMPLE_RATE } from '../shared/ipc';
import { FxChain, fxDefaults, type FxState } from './fx';
import { applyStatic, detectLang, setLang, t, type Key, type Lang } from './i18n';

declare const vc: Api;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- settings (persisted between launches) ----------
interface Voice { id: string; name: string; path: string; hue: number }
interface Settings {
  voices: Voice[]; active: string; inDev: string; outDev: string; gin: number; gout: number; ns: boolean; ec: boolean;
  cfg: EngineConfig; device: string; threads: number; fx: FxState; lang: Lang;
}
const defaults: Settings = {
  voices: [], active: 'original', inDev: '', outDev: '', gin: 100, gout: 100, ns: true, ec: false,
  cfg: { pitch: 0, index: 0.5, f0: 'rmvpe', chunkMs: 80 }, device: '', threads: 0, fx: { ...fxDefaults }, lang: detectLang(),
};
const S: Settings = { ...defaults, ...JSON.parse(localStorage.getItem('resona') ?? '{}') };
S.fx = { ...fxDefaults, ...S.fx };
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
function bindRange(el: HTMLInputElement, out: HTMLElement, fmt: (v: number) => string, get: () => number, set: (v: number) => void) {
  el.value = String(get()); out.textContent = fmt(get()); fillRange(el);
  el.oninput = () => { set(+el.value); out.textContent = fmt(+el.value); fillRange(el); save(); };
}
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e;
}

// ---------- navigation ----------
let page: 'studio' | 'fx' | 'engine' = 'studio';
const refreshTitle = () => { $('page-title').textContent = t(`title.${page}` as Key); };
document.querySelectorAll<HTMLButtonElement>('.nav').forEach(b => b.onclick = () => {
  document.querySelectorAll('.nav').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === `page-${b.dataset.page}`));
  page = b.dataset.page as typeof page; refreshTitle();
});

// ---------- engine ----------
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
  toast(t('toast.engine', { n: info.deviceName }));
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
let inGain: GainNode, outGain: GainNode, anIn: AnalyserNode, anOut: AnalyserNode;
let lastMs = 0;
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
  anIn = ctx.createAnalyser(); anOut = ctx.createAnalyser(); anIn.fftSize = anOut.fftSize = 1024;
  anOut.smoothingTimeConstant = 0.78;
  fxChain = new FxChain(ctx); fxChain.set(S.fx);
  ctx.createMediaStreamSource(stream).connect(inGain);
  inGain.connect(anIn); inGain.connect(cap);
  play.connect(fxChain.input); fxChain.output.connect(outGain); outGain.connect(anOut); outGain.connect(ctx.destination);
  applyGains();
  let busy = false;
  cap.port.onmessage = async (e: MessageEvent<Float32Array>) => {
    if (busy) return; // engine is behind: drop the block so latency never accumulates
    busy = true; const t0 = performance.now();
    try { play.port.postMessage(await vc.process(e.data)); } finally { busy = false; }
    lastMs = lastMs * 0.8 + (performance.now() - t0) * 0.2;
  };
}
function stop() { stream?.getTracks().forEach(t => t.stop()); void ctx?.close(); ctx = null; stream = null; fxChain = null; lastMs = 0; }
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
  const W = cv.width, C = W / 2, N = 120, r0 = 132;
  g.clearRect(0, 0, W, W);
  const live = !!ctx; if (live) anOut.getByteFrequencyData(freq);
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
  requestAnimationFrame(frame);
}
setInterval(() => {
  const lat = Math.round(S.cfg.chunkMs + lastMs);
  $('pill-latency').textContent = ctx ? `≈ ${lat} ${t('ms')}` : `— ${t('ms')}`;
  $('t-lat').textContent = ctx ? `≈ ${lat} ${t('ms')}` : '—'; $('t-chunk').textContent = `${S.cfg.chunkMs} ${t('ms')}`;
}, 400);

// ---------- voices ----------
const ORIGINAL: Voice = { id: 'original', name: '', path: '', hue: 220 }; // name is shown via t('now.original')
const vname = (v: Voice) => (v.id === 'original' ? t('now.original') : v.name);
const vkind = (v: Voice) => (v.path ? t('voice.kind') : t('now.passthrough'));
function renderVoices() {
  const list = $('voice-list'); list.replaceChildren();
  for (const v of [ORIGINAL, ...S.voices]) {
    const el = h('div', `voice${v.id === S.active ? ' on' : ''}`);
    const av = h('div', 'avatar', v.id === 'original' ? '●' : v.name.charAt(0).toUpperCase()); av.style.setProperty('--h', String(v.hue));
    const meta = h('div', 'meta'); meta.append(h('b', '', vname(v)), h('small', '', vkind(v)));
    el.append(av, meta);
    if (v.id !== 'original') {
      const rm = h('button', 'rm', '✕'); rm.title = t('voices.remove');
      rm.onclick = (e) => { e.stopPropagation(); S.voices = S.voices.filter(x => x.id !== v.id); if (S.active === v.id) void selectVoice(ORIGINAL); else { save(); renderVoices(); } };
      el.append(rm);
    }
    el.onclick = () => void selectVoice(v); list.append(el);
  }
}
async function selectVoice(v: Voice) {
  try {
    if (v.path) { toast(t('toast.loading', { n: v.name })); await vc.loadModel(v.path); }
    S.active = v.id; save(); renderVoices(); refreshNow();
    if (v.path) toast(t('toast.ready', { n: v.name }));
  } catch (e) { toast(t('toast.modelFail', { e: (e as Error).message }), true); }
}
async function addVoice(picked?: { name: string; path: string }) {
  const p = picked ?? await vc.pickModel(); if (!p) return;
  const v: Voice = { id: crypto.randomUUID(), name: p.name, path: p.path, hue: Math.floor(Math.random() * 360) };
  S.voices.push(v); await selectVoice(v);
}
$('add-voice').onclick = () => void addVoice();
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drag'); });
addEventListener('dragleave', () => document.body.classList.remove('drag'));
addEventListener('drop', (e) => {
  e.preventDefault(); document.body.classList.remove('drag');
  const f = e.dataTransfer?.files[0]; if (!f) return;
  if (!/\.onnx$/i.test(f.name)) return toast(t('toast.needOnnx'), true);
  void addVoice({ name: f.name.replace(/\.onnx$/i, ''), path: vc.pathFor(f) });
});

// ---------- audio devices ----------
async function fillAudioDevices() {
  await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop())).catch(() => {});
  const devs = await navigator.mediaDevices.enumerateDevices();
  const fill = (sel: HTMLSelectElement, kind: MediaDeviceKind, cur: string) => {
    sel.replaceChildren(...devs.filter(d => d.kind === kind).map(d => new Option(d.label || d.deviceId, d.deviceId)));
    if (cur && [...sel.options].some(o => o.value === cur)) sel.value = cur;
  };
  const si = $<HTMLSelectElement>('in'), so = $<HTMLSelectElement>('out');
  fill(si, 'audioinput', S.inDev); fill(so, 'audiooutput', S.outDev); S.inDev = si.value; S.outDev = so.value;
  si.onchange = () => { S.inDev = si.value; save(); };
  so.onchange = async () => { S.outDev = so.value; save(); if (ctx) await sinkable(ctx).setSinkId(S.outDev); };
}

// ---------- language ----------
function refreshNow() {
  const v = [ORIGINAL, ...S.voices].find(x => x.id === S.active) ?? ORIGINAL;
  $('now-name').textContent = vname(v); $('now-sub').textContent = vkind(v);
}
function applyLang() {
  setLang(S.lang); applyStatic();
  $('lang').textContent = S.lang === 'ru' ? 'EN' : 'RU'; // the button shows the language you will switch to
  refreshTitle(); refreshNow(); renderVoices(); renderFx(); renderDevices(); setRunning(!!ctx);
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
  bindRange($<HTMLInputElement>('pitch'), $('o-pitch'), v => (v > 0 ? `+${v}` : String(v)), () => S.cfg.pitch, v => { S.cfg.pitch = v; syncPresets(); pushCfg(); });
  bindRange($<HTMLInputElement>('index'), $('o-index'), v => `${v}%`, () => Math.round(S.cfg.index * 100), v => { S.cfg.index = v / 100; pushCfg(); });
  bindRange($<HTMLInputElement>('threads'), $('o-threads'), v => (v === 0 ? t('eng.auto') : String(v)), () => S.threads, v => { S.threads = v; });
  $('threads').onchange = () => void chooseDevice(S.device); // recreate the session with the new thread count
  seg('f0', S.cfg.f0, v => { S.cfg.f0 = v as F0Method; save(); pushCfg(); });
  const modeOf = (v: string) => (['40', '80', '200'].includes(v) ? v : '');
  const markChunk = seg('chunk', String(S.cfg.chunkMs), v => { S.cfg.chunkMs = +v as EngineConfig['chunkMs']; markMode(modeOf(String(S.cfg.chunkMs))); save(); pushCfg(); });
  const markMode = seg('mode', modeOf(String(S.cfg.chunkMs)), v => { S.cfg.chunkMs = +v as EngineConfig['chunkMs']; markChunk(v); save(); pushCfg(); });
  for (const key of ['ns', 'ec'] as const) {
    const el = $<HTMLInputElement>(key); el.checked = S[key];
    el.onchange = () => { S[key] = el.checked; save(); if (ctx) toast(t('toast.restart')); };
  }
  const syncPresets = () => document.querySelectorAll<HTMLButtonElement>('#presets button').forEach(b => b.classList.toggle('on', +(b.dataset.p ?? 0) === S.cfg.pitch));
  $('presets').onclick = (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    const p = $<HTMLInputElement>('pitch'); p.value = b.dataset.p ?? '0'; p.dispatchEvent(new Event('input'));
  };
  syncPresets(); applyLang();

  devices = await vc.listDevices();
  if (!devices.some(d => d.id === S.device)) S.device = (devices.find(d => d.kind === 'gpu') ?? devices[0]).id;
  renderDevices(); await chooseDevice(S.device);
  await fillAudioDevices(); pushCfg();
  const act = [ORIGINAL, ...S.voices].find(v => v.id === S.active) ?? ORIGINAL; await selectVoice(act);
  requestAnimationFrame(frame);
}
void init();
