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
const HTTP_PORT = Number(process.env.EYAMBA_HTTP_PORT ?? 8750);
const SERVER_URL = `http://127.0.0.1:${HTTP_PORT}`;
const UI_URL = DEV ? 'http://127.0.0.1:8760' : SERVER_URL;
let serverProc;
let hostToken = '';
let mainWin;
const outputWins = new Map();
let hubSocket;
let quitting = false;
function dataDir() {
    if (process.env.EYAMBA_DATA_DIR)
        return process.env.EYAMBA_DATA_DIR;
    const home = node_os_1.default.homedir();
    if (process.platform === 'darwin')
        return node_path_1.default.join(home, 'Library', 'Application Support', 'Eyambastudio');
    if (process.platform === 'win32')
        return node_path_1.default.join(process.env.APPDATA ?? node_path_1.default.join(home, 'AppData', 'Roaming'), 'Eyambastudio');
    return node_path_1.default.join(process.env.XDG_DATA_HOME ?? node_path_1.default.join(home, '.local', 'share'), 'eyambastudio');
}
/** Lance le service local dans un processus Node séparé (ELECTRON_RUN_AS_NODE), ou s'attache à un service déjà lancé. */
async function ensureServer() {
    if (await ping()) {
        console.log('[desktop] service local déjà actif');
        return;
    }
    const serverEntry = DEV ? node_path_1.default.resolve(__dirname, '..', '..', 'server', 'dist', 'cli.js') : node_path_1.default.join(process.resourcesPath, 'server', 'cli.js');
    const mobileDir = DEV ? node_path_1.default.resolve(__dirname, '..', '..', 'mobile', 'dist') : node_path_1.default.join(process.resourcesPath, 'mobile');
    const webDir = DEV ? undefined : node_path_1.default.resolve(__dirname, '..', 'dist');
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', EYAMBA_MODE: DEV ? 'dev' : (process.env.EYAMBA_MODE ?? 'prod'), EYAMBA_HTTP_PORT: String(HTTP_PORT), EYAMBA_DATA_DIR: dataDir(), EYAMBA_MOBILE_DIR: mobileDir, ...(webDir ? { EYAMBA_WEB_DIR: webDir } : {}) };
    serverProc = (0, node_child_process_1.spawn)(process.execPath, [serverEntry, 'start'], { env, stdio: ['ignore', 'inherit', 'inherit'] });
    serverProc.on('exit', (code) => { console.error(`[desktop] service local arrêté (code ${code})`); if (!quitting)
        electron_1.dialog.showErrorBox('Eyambastudio', `Le service local s'est arrêté (code ${code}). Consultez les journaux.`); });
    for (let i = 0; i < 100; i++) {
        if (await ping())
            return;
        await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error('Le service local ne répond pas.');
}
async function ping() { try {
    const r = await fetch(`${SERVER_URL}/api/v1/system`);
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
    ws.on('close', () => { hubSocket = undefined; setTimeout(connectHub, 1500); });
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
    mainWin = new electron_1.BrowserWindow({ width: 1440, height: 900, minWidth: 1280, minHeight: 720, backgroundColor: '#111317', title: 'Eyambastudio', webPreferences: { preload: node_path_1.default.join(__dirname, 'preload.js'), contextIsolation: true } });
    mainWin.loadURL(`${UI_URL}/#/`);
    mainWin.on('closed', () => { mainWin = undefined; });
}
electron_1.ipcMain.handle('eyamba:info', () => ({ serverUrl: SERVER_URL, uiUrl: UI_URL, dev: DEV, hostToken, dataDir: dataDir(), platform: process.platform, versions: process.versions }));
electron_1.ipcMain.handle('eyamba:displays', () => { const p = electron_1.screen.getPrimaryDisplay(); return electron_1.screen.getAllDisplays().map((d) => displayPayload(d, p.id)); });
electron_1.ipcMain.handle('eyamba:identify', () => { identifyDisplays(); return true; });
electron_1.ipcMain.handle('eyamba:chooseDirectory', async () => { const r = await electron_1.dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
electron_1.ipcMain.handle('eyamba:chooseFiles', async (_e, filters) => { const r = await electron_1.dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters }); return r.canceled ? [] : r.filePaths; });
electron_1.ipcMain.handle('eyamba:openPath', (_e, p) => electron_1.shell.openPath(p));
electron_1.ipcMain.handle('eyamba:showInFolder', (_e, p) => { electron_1.shell.showItemInFolder(p); return true; });
electron_1.ipcMain.handle('eyamba:openExternal', (_e, url) => { if (/^https?:\/\//.test(url))
    return electron_1.shell.openExternal(url); return false; });
electron_1.ipcMain.handle('eyamba:outputs', () => [...outputWins.keys()]);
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
electron_1.app.on('window-all-closed', () => { if (process.platform !== 'darwin')
    electron_1.app.quit(); });
electron_1.app.on('before-quit', () => { quitting = true; hubSocket?.close(); if (serverProc && !serverProc.killed)
    serverProc.kill('SIGTERM'); });
//# sourceMappingURL=main.js.map