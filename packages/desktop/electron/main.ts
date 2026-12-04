import { app, BrowserWindow, screen, ipcMain, dialog, shell, type Display } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import WebSocket from 'ws';

const DEV = process.env.EYAMBA_DEV === '1';
const PACKAGED = app.isPackaged;
const HTTP_PORT = Number(process.env.EYAMBA_HTTP_PORT ?? 8750);
const HTTPS_PORT = Number(process.env.EYAMBA_HTTPS_PORT ?? 8751);
const RTMP_PORT = Number(process.env.EYAMBA_RTMP_PORT ?? 1935);
const SERVER_URL = `http://127.0.0.1:${HTTP_PORT}`;
const UI_URL = DEV ? 'http://127.0.0.1:8760' : SERVER_URL;

let serverProc: ChildProcess | undefined;
let hostToken = '';
let mainWin: BrowserWindow | undefined;
const outputWins = new Map<string, BrowserWindow>();
let hubSocket: WebSocket | undefined;
let quitting = false;

/** Dossier de données : identique à `defaultDataDir()` du serveur (macOS : Application Support, Windows : %APPDATA%, Linux : XDG). */
function dataDir(): string {
  if (process.env.EYAMBA_DATA_DIR) return path.resolve(process.env.EYAMBA_DATA_DIR);
  const home = os.homedir();
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Eyambastudio');
  if (process.platform === 'win32') return path.join(process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming'), 'Eyambastudio');
  return path.join(process.env.XDG_DATA_HOME ?? path.join(home, '.local', 'share'), 'eyambastudio');
}

/**
 * Emplacements des ressources.
 * - Application empaquetée : `<Resources>/server` (copie plate du service : dist + node_modules), `<Resources>/web` (UI compilée),
 *   `<Resources>/mobile` (PWA caméra) ; tout est hors asar car le service tourne dans un processus Node séparé.
 * - Dépôt (pnpm dev:desktop ou `electron .` après build) : paquets voisins du monorepo.
 */
function resourcePaths(): { serverRoot: string; serverEntry: string; mobileDir: string; webDir?: string } {
  if (PACKAGED) {
    const serverRoot = path.join(process.resourcesPath, 'server');
    return { serverRoot, serverEntry: path.join(serverRoot, 'dist', 'cli.js'), mobileDir: path.join(process.resourcesPath, 'mobile'), webDir: path.join(process.resourcesPath, 'web') };
  }
  const serverRoot = path.resolve(__dirname, '..', '..', 'server');
  return { serverRoot, serverEntry: path.join(serverRoot, 'dist', 'cli.js'), mobileDir: path.resolve(__dirname, '..', '..', 'mobile', 'dist'), webDir: DEV ? undefined : path.resolve(__dirname, '..', 'dist') };
}

// Profil Chromium d'Electron (cache, état des fenêtres) séparé des données métier, dans un sous-dossier du dossier de données.
const browserProfile = path.join(dataDir(), 'browser');
app.setPath('userData', browserProfile);
app.setPath('sessionData', browserProfile);

/** Lance le service local dans un processus Node séparé (ELECTRON_RUN_AS_NODE), ou s'attache à un service déjà lancé. */
async function ensureServer(): Promise<void> {
  if (await ping()) { console.log('[desktop] service local déjà actif'); return; }
  const { serverRoot, serverEntry, mobileDir, webDir } = resourcePaths();
  if (!fs.existsSync(serverEntry)) throw new Error(`Service local introuvable : ${serverEntry}`);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    EYAMBA_MODE: DEV ? 'dev' : (process.env.EYAMBA_MODE ?? 'prod'),
    EYAMBA_HTTP_PORT: String(HTTP_PORT),
    EYAMBA_HTTPS_PORT: String(HTTPS_PORT),
    EYAMBA_RTMP_PORT: String(RTMP_PORT),
    EYAMBA_DATA_DIR: dataDir(),
    EYAMBA_MOBILE_DIR: mobileDir,
    ...(webDir ? { EYAMBA_WEB_DIR: webDir } : {}),
  };
  // Sortie du service : terminal en développement, fichier logs/service.log dans le dossier de données sinon (le service tient aussi logs/server.log).
  let stdio: ('ignore' | 'inherit' | number)[] = ['ignore', 'inherit', 'inherit'];
  if (!DEV) {
    try { const logDir = path.join(dataDir(), 'logs'); fs.mkdirSync(logDir, { recursive: true }); const fd = fs.openSync(path.join(logDir, 'service.log'), 'a'); stdio = ['ignore', fd, fd]; } catch { /* terminal */ }
  }
  serverProc = spawn(process.execPath, [serverEntry, 'start'], { env, cwd: serverRoot, stdio, windowsHide: true });
  serverProc.on('exit', (code) => {
    console.error(`[desktop] service local arrêté (code ${code})`);
    serverProc = undefined;
    if (!quitting) dialog.showErrorBox('Eyambastudio', `Le service local s'est arrêté (code ${code}). Consultez ${path.join(dataDir(), 'logs')}.`);
  });
  for (let i = 0; i < 200; i++) { if (await ping()) return; if (!serverProc) break; await new Promise((r) => setTimeout(r, 150)); }
  throw new Error(`Le service local ne répond pas sur ${SERVER_URL}. Vérifiez que le port ${HTTP_PORT} est libre et consultez ${path.join(dataDir(), 'logs')}.`);
}
async function ping(): Promise<boolean> { try { const r = await fetch(`${SERVER_URL}/api/v1/system`, { signal: AbortSignal.timeout(2000) }); return r.ok; } catch { return false; } }
function readHostToken(): string { try { return fs.readFileSync(path.join(dataDir(), 'host.token'), 'utf8').trim(); } catch { return ''; } }
async function api(method: string, p: string, body?: unknown): Promise<unknown> {
  const r = await fetch(`${SERVER_URL}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${hostToken}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${p} → ${r.status} ${await r.text()}`);
  return r.json();
}

function displayPayload(d: Display, primaryId: number) {
  return { id: `display-${d.id}`, label: d.label || (d.id === primaryId ? 'Écran principal' : `Écran ${d.id}`), bounds: d.bounds, scaleFactor: d.scaleFactor, internal: d.internal, primary: d.id === primaryId };
}
async function syncDisplays(): Promise<void> {
  const primary = screen.getPrimaryDisplay();
  const displays = screen.getAllDisplays().map((d) => displayPayload(d, primary.id));
  try { await api('POST', '/api/v1/displays/sync', { displays }); } catch (e) { console.error('[desktop] synchronisation des écrans', e); }
}

/** Ouvre/ferme les fenêtres de sortie selon les rôles attribués côté serveur. */
function reconcileOutputs(displaysState: { id: string; role: string; connected: boolean }[]) {
  const wanted = new Set<string>();
  for (const d of displaysState) {
    if (!d.connected || !['audience', 'stage', 'secondary'].includes(d.role)) continue;
    wanted.add(d.id);
    const sysId = Number(d.id.replace('display-', ''));
    const disp = screen.getAllDisplays().find((x) => x.id === sysId); if (!disp) continue;
    const existing = outputWins.get(d.id);
    const url = `${UI_URL}/#/output/${encodeURIComponent(d.id)}`;
    if (existing && !existing.isDestroyed()) { if (existing.webContents.getURL() !== url) existing.loadURL(url); continue; }
    const win = new BrowserWindow({ x: disp.bounds.x, y: disp.bounds.y, width: disp.bounds.width, height: disp.bounds.height, frame: false, fullscreen: true, backgroundColor: '#000000', alwaysOnTop: false, show: false, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false } });
    win.setMenuBarVisibility(false);
    win.once('ready-to-show', () => win.show());
    win.loadURL(url);
    win.on('closed', () => outputWins.delete(d.id));
    outputWins.set(d.id, win);
  }
  for (const [id, win] of outputWins) if (!wanted.has(id)) { if (!win.isDestroyed()) win.close(); outputWins.delete(id); }
}

function connectHub() {
  if (quitting) return;
  const ws = new WebSocket(`${SERVER_URL.replace('http', 'ws')}/ws?kind=host`);
  hubSocket = ws;
  ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: hostToken, client: 'desktop-main' })));
  ws.on('message', (data) => {
    try {
      const m = JSON.parse(data.toString());
      if (m.type === 'snapshot' && m.state?.displays) reconcileOutputs(m.state.displays);
      if (m.type === 'event' && m.name === 'state.displays') reconcileOutputs(m.payload);
      if (m.type === 'event' && m.name === 'displays.identify') identifyDisplays();
    } catch { /* ignore */ }
  });
  ws.on('close', () => { hubSocket = undefined; if (!quitting) setTimeout(connectHub, 1500); });
  ws.on('error', () => { /* reconnexion par close */ });
}

function identifyDisplays() {
  const primary = screen.getPrimaryDisplay();
  for (const d of screen.getAllDisplays()) {
    const w = new BrowserWindow({ x: d.bounds.x + 40, y: d.bounds.y + 40, width: 420, height: 200, frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, webPreferences: { contextIsolation: true } });
    const info = displayPayload(d, primary.id);
    w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="margin:0;font-family:system-ui;background:rgba(20,20,20,.92);color:#fff;border:3px solid #f2b84b;border-radius:12px;padding:20px"><div style="font-size:40px;font-weight:700">${info.label}</div><div style="font-size:18px;opacity:.8">${d.bounds.width}×${d.bounds.height} · ${info.id}</div></body>`)}`);
    setTimeout(() => { if (!w.isDestroyed()) w.close(); }, 3500);
  }
}

function createMainWindow() {
  mainWin = new BrowserWindow({ width: 1440, height: 900, minWidth: 1280, minHeight: 720, backgroundColor: '#111317', title: 'Eyambastudio', icon: process.platform === 'linux' ? path.join(process.resourcesPath, 'icon.png') : undefined, webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true } });
  mainWin.loadURL(`${UI_URL}/#/`);
  mainWin.on('closed', () => { mainWin = undefined; });
}

ipcMain.handle('eyamba:info', () => ({ serverUrl: SERVER_URL, uiUrl: UI_URL, dev: DEV, packaged: PACKAGED, hostToken, dataDir: dataDir(), platform: process.platform, versions: process.versions, appVersion: app.getVersion() }));
ipcMain.handle('eyamba:displays', () => { const p = screen.getPrimaryDisplay(); return screen.getAllDisplays().map((d) => displayPayload(d, p.id)); });
ipcMain.handle('eyamba:identify', () => { identifyDisplays(); return true; });
ipcMain.handle('eyamba:chooseDirectory', async () => { const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
ipcMain.handle('eyamba:chooseFiles', async (_e, filters?: { name: string; extensions: string[] }[]) => { const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters }); return r.canceled ? [] : r.filePaths; });
ipcMain.handle('eyamba:openPath', (_e, p: string) => shell.openPath(p));
ipcMain.handle('eyamba:showInFolder', (_e, p: string) => { shell.showItemInFolder(p); return true; });
ipcMain.handle('eyamba:openExternal', (_e, url: string) => { if (/^https?:\/\//.test(url)) return shell.openExternal(url); return false; });
ipcMain.handle('eyamba:outputs', () => [...outputWins.keys()]);

// Une seule instance par poste : la régie, ses fenêtres de sortie et le service partagent le même dossier de données et les mêmes ports.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (mainWin && !mainWin.isDestroyed()) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.focus(); } else if (app.isReady()) createMainWindow(); });
  app.whenReady().then(async () => {
    try { await ensureServer(); } catch (e) { dialog.showErrorBox('Eyambastudio', String((e as Error).message)); app.quit(); return; }
    hostToken = readHostToken();
    await syncDisplays();
    screen.on('display-added', () => void syncDisplays());
    screen.on('display-removed', () => void syncDisplays());
    screen.on('display-metrics-changed', () => void syncDisplays());
    connectHub();
    createMainWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createMainWindow(); });
  });
}
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => {
  quitting = true; hubSocket?.close();
  // SIGTERM : arrêt propre du service (fermeture de la base, suppression de host.token). Windows : fin de processus immédiate.
  if (serverProc && !serverProc.killed) serverProc.kill('SIGTERM');
});
// Arrêt demandé par le système ou un terminal (pnpm dev:desktop, tests) : quitter proprement pour arrêter aussi le service.
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => { if (!quitting) app.quit(); });
