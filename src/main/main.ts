import { app, BrowserWindow, dialog, globalShortcut, ipcMain } from 'electron';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Engine } from './engine';

const engine = new Engine();
let win: BrowserWindow | null = null;
const HOTKEY = 'CommandOrControl+Alt+V';

function createWindow() {
  win = new BrowserWindow({
    width: 1180, height: 760, minWidth: 1000, minHeight: 680, title: 'Resona',
    backgroundColor: '#07080c',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#07080c', symbolColor: '#aab0bd', height: 44 },
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.setMenuBarVisibility(false);
  void win.loadFile(join(__dirname, '../renderer/index.html'));

  // Dev helper: RESONA_SHOT=path.png [RESONA_PAGE=fx|engine] [RESONA_LANG=ru|en] [RESONA_BENCH=1] saves a screenshot and closes.
  const shot = process.env.RESONA_SHOT;
  if (shot) win.webContents.once('did-finish-load', () => setTimeout(async () => {
    const page = process.env.RESONA_PAGE, want = process.env.RESONA_LANG;
    if (want) await win!.webContents.executeJavaScript(`document.documentElement.lang !== '${want}' && document.getElementById('lang').click()`);
    if (page) await win!.webContents.executeJavaScript(`document.querySelector('[data-page="${page}"]').click()`);
    if (process.env.RESONA_BENCH) await win!.webContents.executeJavaScript(`document.getElementById('bench-all').click()`);
    setTimeout(async () => { writeFileSync(shot, (await win!.webContents.capturePage()).toPNG()); win!.close(); }, Number(process.env.RESONA_WAIT ?? 800));
  }, 1500));
}

ipcMain.handle('engine:info', () => engine.info());
ipcMain.handle('engine:devices', () => engine.devices());
ipcMain.handle('engine:select', (_e, sel) => engine.select(sel));
ipcMain.handle('engine:bench', (_e, device: string, threads: number) => engine.benchmark(device, threads));
ipcMain.handle('model:pick', async () => {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'ONNX voice model', extensions: ['onnx'] }], properties: ['openFile'] });
  const p = r.filePaths[0];
  if (r.canceled || !p) return null;
  return { name: (p.split(/[\\/]/).pop() ?? p).replace(/\.onnx$/i, ''), path: p };
});
ipcMain.handle('model:load', (_e, path: string) => engine.load(path));
ipcMain.handle('engine:configure', (_e, cfg) => engine.configure(cfg));
ipcMain.handle('audio:process', (_e, buf: Float32Array) => engine.process(buf));

app.whenReady().then(() => {
  createWindow();
  globalShortcut.register(HOTKEY, () => win?.webContents.send('hotkey:toggle'));
});
let closing = false;
app.on('window-all-closed', async () => {
  if (closing) return; closing = true;
  globalShortcut.unregisterAll();
  await engine.dispose();
  app.exit(0); // exit explicitly: native onnxruntime threads must not keep the process alive
});
