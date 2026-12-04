import './styles.css';
import { PhoneSignaling } from './signaling.js';
import { CameraSender, type SenderStats } from './sender.js';

/**
 * Page caméra Eyambastudio (PWA, vanilla TS). Parcours : code → permission caméra/micro → objectif et qualité →
 * attente d'approbation → envoi. Fonctionne sur Safari iOS et Chrome Android ; toute API non standard a un repli.
 * Sécurité : le jeton d'appareil (remis à la réclamation) est conservé dans localStorage et joint à chaque message rtc.*.
 */
type Step = 'code' | 'permission' | 'setup' | 'pending' | 'streaming' | 'revoked' | 'expired' | 'rejected' | 'error';
type QualityPreset = '720p' | '1080p';
interface Session { sessionId: string; token: string; sourceId?: string; label?: string }

const STORE_KEY = 'eyamba.cam.session';
const lang: 'fr' | 'en' = (navigator.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr';
const T: Record<string, [string, string]> = {
  title: ['Caméra Eyambastudio', 'Eyambastudio camera'],
  codeIntro: ['Saisissez le code à 6 caractères affiché par la régie (ou scannez le QR).', 'Enter the 6-character code shown by the control room (or scan the QR code).'],
  codeLabel: ['Code d’appairage', 'Pairing code'], codeSubmit: ['Continuer', 'Continue'], codeChecking: ['Vérification…', 'Checking…'],
  permTitle: ['Autoriser la caméra', 'Allow the camera'],
  permIntro: ['Le navigateur va demander l’accès à la caméra et au micro. Le micro reste coupé par défaut (évite l’écho dans la salle).', 'The browser will ask for camera and microphone access. The microphone stays muted by default (avoids echo in the hall).'],
  permBtn: ['Autoriser', 'Allow'], permDenied: ['Accès refusé. Autorisez la caméra dans les réglages du navigateur puis réessayez.', 'Access denied. Allow the camera in the browser settings and try again.'],
  setupTitle: ['Objectif et qualité', 'Lens and quality'], lens: ['Objectif', 'Lens'], front: ['Avant', 'Front'], back: ['Arrière', 'Back'],
  quality: ['Qualité', 'Quality'], fps: ['Images/s', 'Frames/s'], start: ['Démarrer l’envoi', 'Start sending'],
  pendingTitle: ['En attente d’approbation', 'Waiting for approval'], pendingIntro: ['La régie doit approuver cet appareil. Gardez cette page ouverte.', 'The control room must approve this device. Keep this page open.'],
  streamingTitle: ['Envoi en cours', 'Sending'], stopped: ['Arrêté', 'Stopped'],
  micOn: ['Micro actif', 'Mic on'], micOff: ['Micro coupé', 'Mic muted'], switchLens: ['Changer d’objectif', 'Switch lens'], stop: ['Arrêter', 'Stop'], forget: ['Oublier cet appareil', 'Forget this device'],
  keepAwake: ['Laissez l’écran allumé et cette page au premier plan : en arrière-plan ou écran verrouillé, iOS et Android coupent la caméra.', 'Keep the screen on and this page in the foreground: in the background or with the screen locked, iOS and Android stop the camera.'],
  net: ['Réseau', 'Network'], latency: ['Latence', 'Latency'], battery: ['Batterie', 'Battery'], receivers: ['Récepteurs', 'Receivers'], bitrate: ['Débit', 'Bitrate'], lost: ['Pertes', 'Lost'],
  wsOpen: ['Connecté à la régie', 'Connected to control room'], wsConnecting: ['Connexion…', 'Connecting…'], wsClosed: ['Déconnecté — reconnexion…', 'Disconnected — reconnecting…'],
  revokedTitle: ['Appareil révoqué', 'Device revoked'], revokedIntro: ['La régie a retiré cet appareil. Demandez un nouveau code pour recommencer.', 'The control room removed this device. Ask for a new code to start again.'],
  expiredTitle: ['Code expiré', 'Code expired'], expiredIntro: ['Le code n’est plus valable (10 minutes). Demandez un nouveau QR à la régie.', 'The code is no longer valid (10 minutes). Ask the control room for a new QR code.'],
  rejectedTitle: ['Demande refusée', 'Request declined'], rejectedIntro: ['La régie a refusé cet appareil.', 'The control room declined this device.'],
  restart: ['Recommencer', 'Start over'], errorTitle: ['Erreur', 'Error'], retry: ['Réessayer', 'Retry'],
  notSecure: ['Cette page doit être ouverte en HTTPS (adresse commençant par https://) pour accéder à la caméra.', 'This page must be opened over HTTPS (address starting with https://) to access the camera.'],
  hidden: ['Page passée en arrière-plan : la caméra a pu être coupée. Revenez au premier plan.', 'Page went to the background: the camera may have been stopped. Bring it back to the foreground.'],
  deviceName: ['Nom de cet appareil (facultatif)', 'Name of this device (optional)'], devicePlaceholder: ['iPhone chœur', 'Choir iPhone'],
  caHint: ['Avertissement de certificat ? Installez l’AC locale : /api/v1/network/ca.crt (voir la régie, Paramètres › Réseau).', 'Certificate warning? Install the local CA: /api/v1/network/ca.crt (see Settings › Network in the control room).'],
};
const t = (k: string) => (T[k] ?? [k, k])[lang === 'fr' ? 0 : 1];

/* ---- état ---- */
const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
let step: Step = 'code';
let session: Session | undefined = loadSession();
let code = (params.get('c') ?? '').toUpperCase();
let deviceLabel = '';
let errorMsg = '';
let stream: MediaStream | undefined;
let devices: MediaDeviceInfo[] = [];
let lensId = ''; let facing: 'user' | 'environment' = 'environment';
let quality: QualityPreset = '720p'; let fps: 15 | 30 = 30;
let micOn = false;
let battery: number | null = null;
let wakeLock: { release(): Promise<void> } | undefined;
let statsTimer: number | undefined;
let lastStats: SenderStats = { receivers: 0, connected: 0 };

const sig = new PhoneSignaling();
const sender = new CameraSender(sig, () => (session?.sourceId ? { token: session.token, sourceId: session.sourceId } : undefined), () => stream);
sender.attach();
sender.onChange = () => patchStats();
sig.onStatus = () => patchNet();
sig.onOpen = () => { if (session) sig.send({ type: 'rtc.register', sessionId: session.sessionId, token: session.token }); };
sig.on('rtc.registered', (m) => {
  const st = String(m.state);
  if (st === 'approved') { session = { ...session!, sourceId: String(m.sourceId), label: String(m.label ?? '') }; saveSession(session); sender.iceServers = (m.iceServers as RTCIceServer[]) ?? []; if (stream) go('streaming'); }
  else if (st === 'pending_approval') { if (step === 'streaming') go('pending'); } // sinon : le parcours caméra continue, l'attente s'affiche après « Démarrer »
  else if (st === 'revoked' || st === 'expired' || st === 'rejected') endWith(st);
});
sig.on('rtc.approved', (m) => { session = { ...session!, sourceId: String(m.sourceId), label: String(m.label ?? '') }; saveSession(session); sender.iceServers = (m.iceServers as RTCIceServer[]) ?? []; if (stream) go('streaming'); });
sig.on('rtc.revoked', () => endWith('revoked'));
sig.on('rtc.expired', () => endWith('expired'));
sig.on('rtc.rejected', () => endWith('rejected'));
sig.on('rtc.error', (m) => { const c = String(m.code); if (c === 'revoked' || c === 'bad_token') endWith('revoked'); else if (c === 'replaced') { stopStreaming(); errorMsg = String(m.message); go('error'); } });

function loadSession(): Session | undefined { try { const raw = localStorage.getItem(STORE_KEY); return raw ? JSON.parse(raw) as Session : undefined; } catch { return undefined; } }
function saveSession(s: Session | undefined) { if (s) localStorage.setItem(STORE_KEY, JSON.stringify(s)); else localStorage.removeItem(STORE_KEY); }
function endWith(state: string) { stopStreaming(); sig.close(); saveSession(undefined); session = undefined; go(state === 'expired' ? 'expired' : state === 'rejected' ? 'rejected' : 'revoked'); }
function go(s: Step) { step = s; render(); }

/* ---- caméra ---- */
function constraints(): MediaStreamConstraints {
  const size = quality === '1080p' ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
  const video: MediaTrackConstraints = { ...size, frameRate: { ideal: fps } };
  if (lensId) video.deviceId = { exact: lensId }; else video.facingMode = facing;
  return { video, audio: { echoCancellation: true, noiseSuppression: true } };
}
async function acquire(): Promise<MediaStream> {
  let s: MediaStream;
  try { s = await navigator.mediaDevices.getUserMedia(constraints()); }
  catch (e) {
    // Sans micro (refus ou absence), on continue en vidéo seule.
    if ((e as DOMException).name === 'NotFoundError' || (e as DOMException).name === 'NotAllowedError') { s = await navigator.mediaDevices.getUserMedia({ ...constraints(), audio: false }); }
    else throw e;
  }
  for (const a of s.getAudioTracks()) a.enabled = micOn;
  return s;
}
async function switchStream(): Promise<void> {
  const next = await acquire();
  const old = stream; stream = next;
  for (const tr of next.getTracks()) await sender.replaceTrack(tr);
  old?.getTracks().forEach((tr) => tr.stop());
  const v = document.getElementById('preview') as HTMLVideoElement | null; if (v) v.srcObject = next;
  sender.fullMaxKbps = quality === '1080p' ? 4500 : 2500; await sender.reapplyEncodings();
}
async function refreshDevices() { try { devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); } catch { devices = []; } }
function currentLensLabel(): string { const tr = stream?.getVideoTracks()[0]; return tr?.label || devices.find((d) => d.deviceId === lensId)?.label || (facing === 'user' ? t('front') : t('back')); }

async function requestWakeLock() {
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } };
  if (!nav.wakeLock) return;
  try { wakeLock = await nav.wakeLock.request('screen'); } catch { wakeLock = undefined; }
}
async function watchBattery() {
  const nav = navigator as Navigator & { getBattery?: () => Promise<{ level: number; addEventListener(ev: string, h: () => void): void }> };
  if (!nav.getBattery) { battery = null; return; }
  try { const b = await nav.getBattery(); battery = b.level; b.addEventListener('levelchange', () => { battery = b.level; patchStats(); }); } catch { battery = null; }
}

/* ---- envoi ---- */
async function startSending() {
  if (!session) return go('code');
  sender.fullMaxKbps = quality === '1080p' ? 4500 : 2500;
  sig.connect(); void requestWakeLock(); void watchBattery();
  if (statsTimer) clearInterval(statsTimer);
  statsTimer = window.setInterval(() => void reportStats(), 3000);
  go(session.sourceId ? 'streaming' : 'pending');
}
function stopStreaming() {
  if (statsTimer) { clearInterval(statsTimer); statsTimer = undefined; }
  sender.closeAll();
  stream?.getTracks().forEach((tr) => tr.stop()); stream = undefined;
  void wakeLock?.release().catch(() => undefined); wakeLock = undefined;
}
async function reportStats() {
  if (!session?.sourceId || !stream) return;
  lastStats = await sender.collectStats(); patchStats();
  const vt = stream.getVideoTracks()[0]; const settings = vt?.getSettings?.() ?? {};
  sig.send({ type: 'rtc.stats', token: session.token, sourceId: session.sourceId, width: lastStats.width ?? settings.width, height: lastStats.height ?? settings.height, fps: lastStats.fps ?? settings.frameRate, bitrateKbps: lastStats.bitrateKbps ?? 0, rttMs: lastStats.rttMs ?? 0, packetsLost: lastStats.packetsLost ?? 0, battery, lens: currentLensLabel().slice(0, 80) });
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  void requestWakeLock();
  // Au retour au premier plan, iOS/Android ont pu couper la piste : on la réacquiert.
  if (step === 'streaming' && stream && stream.getVideoTracks().some((tr) => tr.readyState === 'ended' || tr.muted)) void switchStream().catch(() => undefined);
});

/* ---- réclamation du code ---- */
async function claim(): Promise<void> {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 6) { errorMsg = t('codeLabel'); return render(); }
  setBusy(true);
  try {
    const r = await fetch('/api/v1/cameras/pair/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: clean, deviceInfo: { ua: navigator.userAgent.slice(0, 300), label: deviceLabel.slice(0, 80), platform: platformName() } }) });
    const body = await r.json().catch(() => ({})) as { sessionId?: string; token?: string; error?: { code: string; message: string } };
    if (!r.ok || !body.sessionId || !body.token) { if (body.error?.code === 'expired') return go('expired'); errorMsg = body.error?.message ?? `HTTP ${r.status}`; return render(); }
    session = { sessionId: body.sessionId, token: body.token }; saveSession(session); errorMsg = '';
    go('permission');
  } catch (e) { errorMsg = (e as Error).message; render(); } finally { setBusy(false); }
}
function platformName(): string { const ua = navigator.userAgent; if (/iPhone|iPad|iPod/.test(ua)) return 'iOS'; if (/Android/.test(ua)) return 'Android'; return navigator.platform || 'web'; }
function setBusy(b: boolean) { app.querySelectorAll('button').forEach((el) => { (el as HTMLButtonElement).disabled = b; }); }

/* ---- rendu ---- */
function h(html: string): void { app.innerHTML = html; }
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] ?? c));

function render(): void {
  if (!window.isSecureContext) { h(`<main class="screen"><h1>${t('title')}</h1><p class="warn">⚠ ${t('notSecure')}</p><p class="dim">${t('caHint')}</p></main>`); return; }
  switch (step) {
    case 'code': return renderCode();
    case 'permission': return renderPermission();
    case 'setup': return renderSetup();
    case 'pending': return renderPending();
    case 'streaming': return renderStreaming();
    case 'revoked': case 'expired': case 'rejected': return renderEnd(step);
    case 'error': return renderError();
  }
}
function renderError() {
  h(`<main class="screen"><h1>${t('errorTitle')}</h1><p class="warn" role="alert">✖ ${esc(errorMsg)}</p><button class="big" id="retry">${t('retry')}</button></main>`);
  document.getElementById('retry')!.addEventListener('click', () => { errorMsg = ''; go(session ? 'permission' : 'code'); });
}
function renderCode() {
  h(`<main class="screen"><h1>${t('title')}</h1><p>${t('codeIntro')}</p>
    <label class="field"><span>${t('codeLabel')}</span><input id="code" class="code" inputmode="latin" autocapitalize="characters" autocomplete="one-time-code" maxlength="7" value="${esc(code)}" placeholder="ABC123"></label>
    <label class="field"><span>${t('deviceName')}</span><input id="label" maxlength="80" value="${esc(deviceLabel)}" placeholder="${esc(t('devicePlaceholder'))}"></label>
    ${errorMsg ? `<p class="warn" role="alert">✖ ${esc(errorMsg)}</p>` : ''}
    <button class="big primary" id="go">${t('codeSubmit')}</button>
    <p class="dim small">${t('caHint')}</p></main>`);
  const input = document.getElementById('code') as HTMLInputElement; const label = document.getElementById('label') as HTMLInputElement;
  input.addEventListener('input', () => { code = input.value.toUpperCase(); input.value = code; });
  label.addEventListener('input', () => { deviceLabel = label.value; });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') void claim(); });
  document.getElementById('go')!.addEventListener('click', () => void claim());
  if (!code) input.focus();
}
function renderPermission() {
  h(`<main class="screen"><h1>${t('permTitle')}</h1><p>${t('permIntro')}</p>${errorMsg ? `<p class="warn" role="alert">✖ ${esc(errorMsg)}</p>` : ''}<button class="big primary" id="allow">${t('permBtn')}</button></main>`);
  document.getElementById('allow')!.addEventListener('click', async () => {
    setBusy(true);
    try { stream = await acquire(); await refreshDevices(); const vt = stream.getVideoTracks()[0]; lensId = vt?.getSettings?.().deviceId ?? ''; errorMsg = ''; go('setup'); }
    catch (e) { errorMsg = (e as DOMException).name === 'NotAllowedError' ? t('permDenied') : (e as Error).message; render(); }
  });
}
function renderSetup() {
  const opts = devices.map((d, i) => `<option value="${esc(d.deviceId)}" ${d.deviceId === lensId ? 'selected' : ''}>${esc(d.label || `${t('lens')} ${i + 1}`)}</option>`).join('');
  h(`<main class="screen"><h1>${t('setupTitle')}</h1>
    <video id="preview" class="preview" autoplay playsinline muted></video>
    <label class="field"><span>${t('lens')}</span><div class="row"><select id="lens">${opts}</select><button id="flip" class="sm" type="button">⟲ ${facing === 'user' ? t('back') : t('front')}</button></div></label>
    <div class="row2"><label class="field"><span>${t('quality')}</span><select id="quality"><option value="720p" ${quality === '720p' ? 'selected' : ''}>720p</option><option value="1080p" ${quality === '1080p' ? 'selected' : ''}>1080p</option></select></label>
    <label class="field"><span>${t('fps')}</span><select id="fps"><option value="30" ${fps === 30 ? 'selected' : ''}>30</option><option value="15" ${fps === 15 ? 'selected' : ''}>15</option></select></label></div>
    ${errorMsg ? `<p class="warn" role="alert">✖ ${esc(errorMsg)}</p>` : ''}
    <button class="big primary" id="start">${t('start')}</button>
    <p class="warn small">⚠ ${t('keepAwake')}</p></main>`);
  const v = document.getElementById('preview') as HTMLVideoElement; if (stream) v.srcObject = stream;
  const apply = async () => { try { await switchStream(); errorMsg = ''; } catch (e) { errorMsg = (e as Error).message; render(); } };
  (document.getElementById('lens') as HTMLSelectElement).addEventListener('change', (e) => { lensId = (e.target as HTMLSelectElement).value; void apply(); });
  document.getElementById('flip')!.addEventListener('click', () => { facing = facing === 'user' ? 'environment' : 'user'; lensId = ''; void apply().then(() => { lensId = stream?.getVideoTracks()[0]?.getSettings?.().deviceId ?? ''; render(); }); });
  (document.getElementById('quality') as HTMLSelectElement).addEventListener('change', (e) => { quality = (e.target as HTMLSelectElement).value as QualityPreset; void apply(); });
  (document.getElementById('fps') as HTMLSelectElement).addEventListener('change', (e) => { fps = Number((e.target as HTMLSelectElement).value) === 15 ? 15 : 30; void apply(); });
  document.getElementById('start')!.addEventListener('click', () => void startSending());
}
function renderPending() {
  h(`<main class="screen"><h1>${t('pendingTitle')}</h1><div class="spinner" aria-hidden="true"></div><p>${t('pendingIntro')}</p><p class="dim">${esc(deviceLabel || platformName())}</p><p id="net" class="net"></p><button class="sm" id="stop">${t('stop')}</button></main>`);
  document.getElementById('stop')!.addEventListener('click', () => { if (statsTimer) { clearInterval(statsTimer); statsTimer = undefined; } sig.close(); go('setup'); });
  patchNet();
}
function renderStreaming() {
  h(`<main class="screen streaming"><header><h1>● ${t('streamingTitle')}</h1><span class="dim">${esc(session?.label ?? '')}</span></header>
    <video id="preview" class="preview small" autoplay playsinline muted></video>
    <p id="net" class="net"></p>
    <dl class="stats" id="stats"></dl>
    <div class="actions">
      <button id="mic" class="big ${micOn ? 'on' : ''}" aria-pressed="${micOn}">${micOn ? '🎤 ' + t('micOn') : '🔇 ' + t('micOff')}</button>
      <button id="switch" class="big">${t('switchLens')}</button>
      <button id="stop" class="big danger">${t('stop')}</button>
    </div>
    <p class="warn small">⚠ ${t('keepAwake')}</p>
    <p id="hidden" class="warn small" hidden>⚠ ${t('hidden')}</p>
    <button id="forget" class="link">${t('forget')}</button></main>`);
  const v = document.getElementById('preview') as HTMLVideoElement; if (stream) v.srcObject = stream;
  document.getElementById('mic')!.addEventListener('click', () => { micOn = !micOn; stream?.getAudioTracks().forEach((a) => { a.enabled = micOn; }); const b = document.getElementById('mic')!; b.textContent = micOn ? '🎤 ' + t('micOn') : '🔇 ' + t('micOff'); b.classList.toggle('on', micOn); b.setAttribute('aria-pressed', String(micOn)); });
  document.getElementById('switch')!.addEventListener('click', async () => {
    await refreshDevices(); const i = devices.findIndex((d) => d.deviceId === lensId);
    if (devices.length > 1) lensId = devices[(i + 1) % devices.length].deviceId; else { facing = facing === 'user' ? 'environment' : 'user'; lensId = ''; }
    try { await switchStream(); } catch (e) { errorMsg = (e as Error).message; }
    patchStats();
  });
  document.getElementById('stop')!.addEventListener('click', () => { stopStreaming(); sig.close(); go('permission'); });
  document.getElementById('forget')!.addEventListener('click', () => { stopStreaming(); sig.close(); saveSession(undefined); session = undefined; code = ''; go('code'); });
  patchNet(); patchStats();
}
function renderEnd(s: 'revoked' | 'expired' | 'rejected') {
  h(`<main class="screen"><h1>${t(`${s}Title`)}</h1><p>${t(`${s}Intro`)}</p><button class="big primary" id="restart">${t('restart')}</button></main>`);
  document.getElementById('restart')!.addEventListener('click', () => { code = ''; errorMsg = ''; go('code'); });
}
function patchNet() {
  const el = document.getElementById('net'); if (!el) return;
  const s = sig.status; el.textContent = s === 'open' ? '● ' + t('wsOpen') : s === 'connecting' ? '○ ' + t('wsConnecting') : '○ ' + t('wsClosed'); el.className = `net ${s}`;
}
function patchStats() {
  const el = document.getElementById('stats'); if (!el) return;
  const st = lastStats; const res = st.width && st.height ? `${st.width}×${st.height}` : '—';
  const rows: [string, string][] = [[t('receivers'), `${st.connected}/${st.receivers}`], [t('quality'), `${res} · ${st.fps ?? '—'} ${t('fps').toLowerCase()}`], [t('bitrate'), st.bitrateKbps !== undefined ? `${st.bitrateKbps} kbit/s` : '—'], [t('latency'), st.rttMs !== undefined ? `${st.rttMs} ms` : '—'], [t('lost'), st.packetsLost !== undefined ? String(st.packetsLost) : '—'], [t('battery'), battery === null ? '—' : `${Math.round(battery * 100)} %`], [t('lens'), currentLensLabel()]];
  el.innerHTML = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
  const hid = document.getElementById('hidden'); if (hid) hid.hidden = document.visibilityState === 'visible';
}

/* ---- démarrage ---- */
document.title = t('title'); document.documentElement.lang = lang;
if (session) {
  // Session mémorisée (rechargement) : on reprend sans ressaisir le code ; le serveur dira si elle est encore valable.
  step = 'permission';
  sig.connect();
} else if (params.get('s') && code) {
  step = 'code';
}
render();
