"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const node_child_process_1 = require("node:child_process");
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const ws_1 = __importDefault(require("ws"));
const DEV = process.env.EYAMBA_DEV === '1';
const PACKAGED = electron_1.app.isPackaged;
const HTTP_PORT = Number(process.env.EYAMBA_HTTP_PORT ?? 8750);
const HTTPS_PORT = Number(process.env.EYAMBA_HTTPS_PORT ?? 8751);
const RTMP_PORT = Number(process.env.EYAMBA_RTMP_PORT ?? 1935);
const SERVER_URL = `http://127.0.0.1:${HTTP_PORT}`;
const UI_URL = DEV ? 'http://127.0.0.1:8760' : SERVER_URL;
let serverProc;
let hostToken = '';
let mainWin;
const outputWins = new Map();
let hubSocket;
let quitting = false;
/** Dossier de données : identique à `defaultDataDir()` du serveur (macOS : Application Support, Windows : %APPDATA%, Linux : XDG). */
function dataDir() {
    if (process.env.EYAMBA_DATA_DIR)
        return node_path_1.default.resolve(process.env.EYAMBA_DATA_DIR);
    const home = node_os_1.default.homedir();
    if (process.platform === 'darwin')
        return node_path_1.default.join(home, 'Library', 'Application Support', 'Eyambastudio');
    if (process.platform === 'win32')
        return node_path_1.default.join(process.env.APPDATA ?? node_path_1.default.join(home, 'AppData', 'Roaming'), 'Eyambastudio');
    return node_path_1.default.join(process.env.XDG_DATA_HOME ?? node_path_1.default.join(home, '.local', 'share'), 'eyambastudio');
}
/**
 * Emplacements des ressources.
 * - Application empaquetée : `<Resources>/server` (copie plate du service : dist + node_modules), `<Resources>/web` (UI compilée),
 *   `<Resources>/mobile` (PWA caméra) ; tout est hors asar car le service tourne dans un processus Node séparé.
 * - Dépôt (pnpm dev:desktop ou `electron .` après build) : paquets voisins du monorepo.
 */
function resourcePaths() {
    if (PACKAGED) {
        const serverRoot = node_path_1.default.join(process.resourcesPath, 'server');
        return { serverRoot, serverEntry: node_path_1.default.join(serverRoot, 'dist', 'cli.js'), mobileDir: node_path_1.default.join(process.resourcesPath, 'mobile'), webDir: node_path_1.default.join(process.resourcesPath, 'web') };
    }
    const serverRoot = node_path_1.default.resolve(__dirname, '..', '..', 'server');
    return { serverRoot, serverEntry: node_path_1.default.join(serverRoot, 'dist', 'cli.js'), mobileDir: node_path_1.default.resolve(__dirname, '..', '..', 'mobile', 'dist'), webDir: DEV ? undefined : node_path_1.default.resolve(__dirname, '..', 'dist') };
}
// Profil Chromium d'Electron (cache, état des fenêtres) séparé des données métier, dans un sous-dossier du dossier de données.
const browserProfile = node_path_1.default.join(dataDir(), 'browser');
electron_1.app.setPath('userData', browserProfile);
electron_1.app.setPath('sessionData', browserProfile);
/** Lance le service local dans un processus Node séparé (ELECTRON_RUN_AS_NODE), ou s'attache à un service déjà lancé. */
async function ensureServer() {
    if (await ping()) {
        console.log('[desktop] service local déjà actif');
        return;
    }
    const { serverRoot, serverEntry, mobileDir, webDir } = resourcePaths();
    if (!node_fs_1.default.existsSync(serverEntry))
        throw new Error(`Service local introuvable : ${serverEntry}`);
    const env = {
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
    let stdio = ['ignore', 'inherit', 'inherit'];
    if (!DEV) {
        try {
            const logDir = node_path_1.default.join(dataDir(), 'logs');
            node_fs_1.default.mkdirSync(logDir, { recursive: true });
            const fd = node_fs_1.default.openSync(node_path_1.default.join(logDir, 'service.log'), 'a');
            stdio = ['ignore', fd, fd];
        }
        catch { /* terminal */ }
    }
    serverProc = (0, node_child_process_1.spawn)(process.execPath, [serverEntry, 'start'], { env, cwd: serverRoot, stdio, windowsHide: true });
    serverProc.on('exit', (code) => {
        console.error(`[desktop] service local arrêté (code ${code})`);
        serverProc = undefined;
        if (!quitting)
            electron_1.dialog.showErrorBox('Eyambastudio', `Le service local s'est arrêté (code ${code}). Consultez ${node_path_1.default.join(dataDir(), 'logs')}.`);
    });
    for (let i = 0; i < 200; i++) {
        if (await ping())
            return;
        if (!serverProc)
            break;
        await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`Le service local ne répond pas sur ${SERVER_URL}. Vérifiez que le port ${HTTP_PORT} est libre et consultez ${node_path_1.default.join(dataDir(), 'logs')}.`);
}
async function ping() { try {
    const r = await fetch(`${SERVER_URL}/api/v1/system`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
}
catch {
    return false;
} }
function readHostToken() { try {
    return node_fs_1.default.readFileSync(node_path_1.default.join(dataDir(), 'host.token'), 'utf8').trim();
}
catch {
    return '';
} }
async function api(method, p, body) {
    const r = await fetch(`${SERVER_URL}${p}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${hostToken}` }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!r.ok)
        throw new Error(`${method} ${p} → ${r.status} ${await r.text()}`);
    return r.json();
}
function displayPayload(d, primaryId) {
    return { id: `display-${d.id}`, label: d.label || (d.id === primaryId ? 'Écran principal' : `Écran ${d.id}`), bounds: d.bounds, scaleFactor: d.scaleFactor, internal: d.internal, primary: d.id === primaryId };
}
async function syncDisplays() {
    const primary = electron_1.screen.getPrimaryDisplay();
    const displays = electron_1.screen.getAllDisplays().map((d) => displayPayload(d, primary.id));
    try {
        await api('POST', '/api/v1/displays/sync', { displays });
    }
    catch (e) {
        console.error('[desktop] synchronisation des écrans', e);
    }
}
/** Ouvre/ferme les fenêtres de sortie selon les rôles attribués côté serveur. */
function reconcileOutputs(displaysState) {
    const wanted = new Set();
    for (const d of displaysState) {
        if (!d.connected || !['audience', 'stage', 'secondary'].includes(d.role))
            continue;
        wanted.add(d.id);
        const sysId = Number(d.id.replace('display-', ''));
        const disp = electron_1.screen.getAllDisplays().find((x) => x.id === sysId);
        if (!disp)
            continue;
        const existing = outputWins.get(d.id);
        const url = `${UI_URL}/#/output/${encodeURIComponent(d.id)}`;
        if (existing && !existing.isDestroyed()) {
            if (existing.webContents.getURL() !== url)
                existing.loadURL(url);
            continue;
        }
        const win = new electron_1.BrowserWindow({ x: disp.bounds.x, y: disp.bounds.y, width: disp.bounds.width, height: disp.bounds.height, frame: false, fullscreen: true, backgroundColor: '#000000', alwaysOnTop: false, show: false, webPreferences: { preload: node_path_1.default.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false } });
        win.setMenuBarVisibility(false);
        win.once('ready-to-show', () => win.show());
        win.loadURL(url);
        win.on('closed', () => outputWins.delete(d.id));
        outputWins.set(d.id, win);
    }
    for (const [id, win] of outputWins)
        if (!wanted.has(id)) {
            if (!win.isDestroyed())
                win.close();
            outputWins.delete(id);
        }
}
function connectHub() {
    if (quitting)
        return;
    const ws = new ws_1.default(`${SERVER_URL.replace('http', 'ws')}/ws?kind=host`);
    hubSocket = ws;
    ws.on('open', () => ws.send(JSON.stringify({ type: 'hello', token: hostToken, client: 'desktop-main' })));
    ws.on('message', (data) => {
        try {
            const m = JSON.parse(data.toString());
            if (m.type === 'snapshot' && m.state?.displays)
                reconcileOutputs(m.state.displays);
            if (m.type === 'event' && m.name === 'state.displays')
                reconcileOutputs(m.payload);
            if (m.type === 'event' && m.name === 'displays.identify')
                identifyDisplays();
        }
        catch { /* ignore */ }
    });
    ws.on('close', () => { hubSocket = undefined; if (!quitting)
        setTimeout(connectHub, 1500); });
    ws.on('error', () => { });
}
function identifyDisplays() {
    const primary = electron_1.screen.getPrimaryDisplay();
    for (const d of electron_1.screen.getAllDisplays()) {
        const w = new electron_1.BrowserWindow({ x: d.bounds.x + 40, y: d.bounds.y + 40, width: 420, height: 200, frame: false, transparent: true, alwaysOnTop: true, focusable: false, skipTaskbar: true, webPreferences: { contextIsolation: true } });
        const info = displayPayload(d, primary.id);
        w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="margin:0;font-family:system-ui;background:rgba(20,20,20,.92);color:#fff;border:3px solid #f2b84b;border-radius:12px;padding:20px"><div style="font-size:40px;font-weight:700">${info.label}</div><div style="font-size:18px;opacity:.8">${d.bounds.width}×${d.bounds.height} · ${info.id}</div></body>`)}`);
        setTimeout(() => { if (!w.isDestroyed())
            w.close(); }, 3500);
    }
}
function createMainWindow() {
    mainWin = new electron_1.BrowserWindow({ width: 1440, height: 900, minWidth: 1280, minHeight: 720, backgroundColor: '#111317', title: 'Eyambastudio', icon: process.platform === 'linux' ? node_path_1.default.join(process.resourcesPath, 'icon.png') : undefined, webPreferences: { preload: node_path_1.default.join(__dirname, 'preload.js'), contextIsolation: true } });
    mainWin.loadURL(`${UI_URL}/#/`);
    mainWin.on('closed', () => { mainWin = undefined; });
}
electron_1.ipcMain.handle('eyamba:info', () => ({ serverUrl: SERVER_URL, uiUrl: UI_URL, dev: DEV, packaged: PACKAGED, hostToken, dataDir: dataDir(), platform: process.platform, versions: process.versions, appVersion: electron_1.app.getVersion() }));
electron_1.ipcMain.handle('eyamba:displays', () => { const p = electron_1.screen.getPrimaryDisplay(); return electron_1.screen.getAllDisplays().map((d) => displayPayload(d, p.id)); });
electron_1.ipcMain.handle('eyamba:identify', () => { identifyDisplays(); return true; });
electron_1.ipcMain.handle('eyamba:chooseDirectory', async () => { const r = await electron_1.dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
electron_1.ipcMain.handle('eyamba:chooseFiles', async (_e, filters) => { const r = await electron_1.dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters }); return r.canceled ? [] : r.filePaths; });
electron_1.ipcMain.handle('eyamba:openPath', (_e, p) => electron_1.shell.openPath(p));
electron_1.ipcMain.handle('eyamba:showInFolder', (_e, p) => { electron_1.shell.showItemInFolder(p); return true; });
electron_1.ipcMain.handle('eyamba:openExternal', (_e, url) => { if (/^https?:\/\//.test(url))
    return electron_1.shell.openExternal(url); return false; });
electron_1.ipcMain.handle('eyamba:outputs', () => [...outputWins.keys()]);
// Une seule instance par poste : la régie, ses fenêtres de sortie et le service partagent le même dossier de données et les mêmes ports.
if (!electron_1.app.requestSingleInstanceLock()) {
    electron_1.app.quit();
}
else {
    electron_1.app.on('second-instance', () => { if (mainWin && !mainWin.isDestroyed()) {
        if (mainWin.isMinimized())
            mainWin.restore();
        mainWin.focus();
    }
    else if (electron_1.app.isReady())
        createMainWindow(); });
    electron_1.app.whenReady().then(async () => {
        try {
            await ensureServer();
        }
        catch (e) {
            electron_1.dialog.showErrorBox('Eyambastudio', String(e.message));
            electron_1.app.quit();
            return;
        }
        hostToken = readHostToken();
        await syncDisplays();
        electron_1.screen.on('display-added', () => void syncDisplays());
        electron_1.screen.on('display-removed', () => void syncDisplays());
        electron_1.screen.on('display-metrics-changed', () => void syncDisplays());
        connectHub();
        createMainWindow();
        electron_1.app.on('activate', () => { if (electron_1.BrowserWindow.getAllWindows().length === 0)
            createMainWindow(); });
    });
}
electron_1.app.on('window-all-closed', () => { if (process.platform !== 'darwin')
    electron_1.app.quit(); });
electron_1.app.on('before-quit', () => {
    quitting = true;
    hubSocket?.close();
    // SIGTERM : arrêt propre du service (fermeture de la base, suppression de host.token). Windows : fin de processus immédiate.
    if (serverProc && !serverProc.killed)
        serverProc.kill('SIGTERM');
});
// Arrêt demandé par le système ou un terminal (pnpm dev:desktop, tests) : quitter proprement pour arrêter aussi le service.
for (const sig of ['SIGTERM', 'SIGINT'])
    process.on(sig, () => { if (!quitting)
        electron_1.app.quit(); });
//# sourceMappingURL=main.js.map