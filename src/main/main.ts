import { app, BrowserWindow, dialog, globalShortcut, ipcMain, nativeImage, net, shell } from 'electron';
import { writeFileSync } from 'node:fs';
import { writeWav } from './dsp/wav';
import { join } from 'node:path';
import type { EngineConfig, EngineSel, LinkId, ModelProgress, VoicePatch, VoiceRequest } from '../shared/ipc';
import { Engine } from './engine';
import { ModelStore } from './rvc/modelstore';
import { VoiceLibrary } from './voices';

let win: BrowserWindow | null = null;
const HOTKEY = 'CommandOrControl+Alt+V';
const send = (channel: string, payload: unknown) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };

// Base models live in the user's data folder; RESONA_MODELS overrides it (handy for development).
const store = new ModelStore(process.env.RESONA_MODELS ?? join(app.getPath('userData'), 'models'), (url, init) => net.fetch(String(url), init as never) as never);
// Dev helper RESONA_E2E=<speech.wav> [RESONA_E2E_VOICE=<voice.onnx>] RESONA_E2E_OUT=<out.wav> [RESONA_E2E_SHOT=<png> RESONA_E2E_SHOT_AT=<s>]: Chromium plays the wav as the
// microphone, the real UI starts the voice, and everything the engine emits is recorded to a wav (Chromium uses fake audio devices, so nothing is audible).
const e2e = process.env.RESONA_E2E ? { wav: process.env.RESONA_E2E, voice: process.env.RESONA_E2E_VOICE ?? '', out: process.env.RESONA_E2E_OUT ?? 'e2e-out.wav', pcm: [] as Float32Array[] } : null;
if (e2e) {
  app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  app.commandLine.appendSwitch('use-file-for-fake-audio-capture', `${e2e.wav}%noloop`);
}
if (process.env.RESONA_SHOT || process.env.RESONA_E2E) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); // keep painting when the window is covered, so screenshots are fresh
const engine = new Engine(store, { onOutput: pcm => { e2e?.pcm.push(pcm); send('audio:out', pcm); }, onNotice: n => send('engine:notice', n) });
let download: AbortController | null = null;

const library = new VoiceLibrary(process.env.RESONA_VOICES ?? join(app.getPath('userData'), 'voices'), {
  templateDir: join(app.getAppPath(), 'assets', 'templates'),
  iconFrom: (p) => { // a centred square, 128 px, as a data URL
    const img = nativeImage.createFromPath(p); if (img.isEmpty()) return undefined;
    const { width, height } = img.getSize(), s = Math.min(width, height);
    return img.crop({ x: Math.floor((width - s) / 2), y: Math.floor((height - s) / 2), width: s, height: s }).resize({ width: 128, height: 128, quality: 'good' }).toDataURL();
  },
});
const LINKS: Record<LinkId, string> = {
  vbcable: 'https://vb-audio.com/Cable/', voicemeeter: 'https://vb-audio.com/Voicemeeter/',
  sound: 'ms-settings:sound', project: 'https://github.com/fr0z3en/resona-ai-voicechanger',
};

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 760, minWidth: 1000, minHeight: 680, title: 'Resona',
    backgroundColor: '#07080c',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#07080c', symbolColor: '#aab0bd', height: 44 },
    // the global hotkey starts audio without a click in the window, which Chromium would otherwise block
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false }, // a voice changer keeps working behind a game window; never let Chromium throttle it
  });
  win.setMenuBarVisibility(false);
  void win.loadFile(join(__dirname, '../renderer/index.html'));
  setInterval(() => send('engine:stats', engine.stats()), 500).unref();

  if (e2e) win.webContents.once('did-finish-load', () => setTimeout(async () => {
    const js = (code: string) => win!.webContents.executeJavaScript(code);
    if (e2e.voice) await js(`vc.loadVoice(${JSON.stringify(e2e.voice)})`);
    if (process.env.RESONA_LANG) await js(`document.documentElement.lang !== '${process.env.RESONA_LANG}' && document.getElementById('lang').click()`);
    await js(`new Promise(r => { const t = setInterval(() => { if (document.querySelector('#pill-engine.ok')) { clearInterval(t); r(0); } }, 200); })`); // the engine has its device
    if (process.env.RESONA_E2E_PICK) await js(`document.querySelectorAll('.voice')[${Number(process.env.RESONA_E2E_PICK)}].click()`); // 0 = Original, 1.. = library order
    if (process.env.RESONA_E2E_WAIT_VOICE) for (let i = 0; i < 180 && !engine.info().voice; i++) await new Promise(r => setTimeout(r, 500)); // the saved voice loads in the background
    await js(`document.getElementById('toggle').click()`);
    if (process.env.RESONA_E2E_SHOT) { // screenshot of the running app, some seconds into the stream
      await new Promise(r => setTimeout(r, Number(process.env.RESONA_E2E_SHOT_AT ?? 7) * 1000));
        writeFileSync(process.env.RESONA_E2E_SHOT, (await win!.webContents.capturePage()).toPNG());
    }
    await new Promise(r => setTimeout(r, Number(process.env.RESONA_E2E_SECONDS ?? 14) * 1000));
    const n = e2e.pcm.reduce((s, p) => s + p.length, 0), out = new Float32Array(n); let o = 0; for (const p of e2e.pcm) { out.set(p, o); o += p.length; }
    writeFileSync(e2e.out, writeWav({ sampleRate: 48000, samples: out }));
    console.log('E2E', JSON.stringify({ seconds: n / 48000, stats: engine.stats() }));
    win!.close();
  }, 2000));

  // Dev helper: RESONA_SHOT=path.png [RESONA_PAGE=fx|engine] [RESONA_LANG=ru|en] [RESONA_BENCH=1] [RESONA_EVAL=<js>] saves a screenshot and closes.
  const shot = process.env.RESONA_SHOT;
  if (shot) win.webContents.once('did-finish-load', () => setTimeout(async () => {
    const page = process.env.RESONA_PAGE, want = process.env.RESONA_LANG;
    if (want) await win!.webContents.executeJavaScript(`document.documentElement.lang !== '${want}' && document.getElementById('lang').click()`);
    if (page) await win!.webContents.executeJavaScript(`document.querySelector('[data-page="${page}"]').click()`);
    if (process.env.RESONA_BENCH) await win!.webContents.executeJavaScript(`document.getElementById('bench-all').click()`);
    if (process.env.RESONA_EVAL) await win!.webContents.executeJavaScript(process.env.RESONA_EVAL);
    setTimeout(async () => { writeFileSync(shot, (await win!.webContents.capturePage()).toPNG()); win!.close(); }, Number(process.env.RESONA_WAIT ?? 800));
  }, 1500));
}

ipcMain.handle('engine:info', () => engine.info());
ipcMain.handle('engine:devices', () => engine.devices());
ipcMain.handle('engine:select', (_e, sel: EngineSel) => engine.select(sel));
ipcMain.handle('engine:bench', (_e, device: string, threads: number) => engine.benchmark(device, threads));
ipcMain.handle('engine:configure', (_e, cfg: EngineConfig) => engine.configure(cfg));
ipcMain.handle('engine:reset', () => engine.reset());
ipcMain.handle('voice:load', (_e, req: VoiceRequest) => engine.loadVoice(req, req.name));
ipcMain.handle('voice:unload', () => engine.unloadVoice());
ipcMain.handle('models:status', () => store.status());
ipcMain.handle('models:download', async (_e, ids?: string[]) => {
  if (download) throw new Error('a download is already running');
  download = new AbortController();
  let last = 0;
  try {
    await store.downloadMissing((p: ModelProgress) => { const now = Date.now(); if (now - last > 100 || p.received === p.total) { last = now; send('models:progress', p); } }, download.signal, ids);
  } finally { download = null; }
});
ipcMain.handle('models:cancel', () => { download?.abort(); });

ipcMain.handle('voices:list', () => library.list());
ipcMain.handle('voices:import', (_e, paths: string[]) => library.import(paths));
ipcMain.handle('voices:pick', async () => {
  const r = await dialog.showOpenDialog({ title: 'Add voices', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'RVC voices (.pth .onnx .index .zip)', extensions: ['pth', 'onnx', 'index', 'zip'] }, { name: 'All files', extensions: ['*'] }] });
  return r.canceled || !r.filePaths.length ? null : library.import(r.filePaths);
});
ipcMain.handle('voices:update', (_e, id: string, patch: VoicePatch) => library.update(id, patch));
ipcMain.handle('voices:remove', (_e, id: string) => { library.remove(id); }); // the renderer switches away first if it is the active voice
ipcMain.handle('voices:attachIndex', async (_e, id: string) => {
  const r = await dialog.showOpenDialog({ title: 'Choose the .index file', properties: ['openFile'], filters: [{ name: 'Index', extensions: ['index'] }] });
  return r.canceled || !r.filePaths[0] ? null : library.attachIndex(id, r.filePaths[0]);
});
ipcMain.handle('app:open', (_e, id: LinkId) => { const url = LINKS[id]; if (url) return shell.openExternal(url); });
ipcMain.on('audio:push', (_e, block: Float32Array) => engine.push(block));

app.whenReady().then(async () => {
  if (process.env.RESONA_E2E_IMPORT) { // dev: import voices before the window opens
    const r = await library.import(process.env.RESONA_E2E_IMPORT.split(';'));
    console.log('IMPORT', JSON.stringify({ added: r.added.map(v => ({ name: v.name, v: v.version, rate: v.rate, index: !!v.index, icon: !!v.icon })), issues: r.issues }));
  }
  createWindow();
  globalShortcut.register(HOTKEY, () => send('hotkey:toggle', null));
});

let closing = false;
app.on('window-all-closed', async () => {
  if (closing) return; closing = true;
  globalShortcut.unregisterAll();
  await engine.dispose();
  app.exit(0); // exit explicitly: native onnxruntime threads must not keep the process alive
});
