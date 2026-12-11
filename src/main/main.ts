import { app, BrowserWindow, dialog, globalShortcut, ipcMain, net } from 'electron';
import { writeFileSync } from 'node:fs';
import { writeWav } from './dsp/wav';
import { join } from 'node:path';
import type { EngineConfig, EngineSel, ModelProgress } from '../shared/ipc';
import { Engine } from './engine';
import { ModelStore } from './rvc/modelstore';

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
    if (process.env.RESONA_E2E_WAIT_VOICE) for (let i = 0; i < 60 && !engine.info().voice; i++) await new Promise(r => setTimeout(r, 500)); // the saved voice loads in the background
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
ipcMain.handle('model:pick', async () => {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'RVC voice (ONNX)', extensions: ['onnx'] }], properties: ['openFile'] });
  const p = r.filePaths[0];
  if (r.canceled || !p) return null;
  return { name: (p.split(/[\\/]/).pop() ?? p).replace(/\.onnx$/i, ''), path: p };
});
ipcMain.handle('voice:load', (_e, path: string) => engine.loadVoice(path));
ipcMain.handle('voice:unload', () => engine.unloadVoice());
ipcMain.handle('models:status', () => store.status());
ipcMain.handle('models:download', async () => {
  if (download) throw new Error('a download is already running');
  download = new AbortController();
  let last = 0;
  try {
    await store.downloadMissing((p: ModelProgress) => { const now = Date.now(); if (now - last > 100 || p.received === p.total) { last = now; send('models:progress', p); } }, download.signal);
  } finally { download = null; }
});
ipcMain.handle('models:cancel', () => { download?.abort(); });
ipcMain.on('audio:push', (_e, block: Float32Array) => engine.push(block));

app.whenReady().then(() => {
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
