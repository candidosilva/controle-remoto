'use strict';

/* =========================================================================
 * Controle Remoto LG (webOS) — fala direto com a TV pela rede local.
 *
 * Protocolo (SSAP):
 *  1. WebSocket seguro em wss://IP:3001
 *  2. Mensagem "register" → a TV pede confirmação na tela na primeira vez
 *     e devolve um "client-key", guardado no celular para as próximas vezes.
 *  3. Volume: requests ssap://audio/volumeUp / volumeDown
 *  4. Direcionais/OK: abre o "pointer input socket" e envia
 *     "type:button\nname:UP\n\n"
 * ========================================================================= */

const SIGNATURE =
  'eyJhbGdvcml0aG0iOiJSU0EtU0hBMjU2Iiwia2V5SWQiOiJ0ZXN0LXNpZ25pbm' +
  'ctY2VydCIsInNpZ25hdHVyZVZlcnNpb24iOjF9.hrVRgjCwXVvE2OOSpDZ58hR' +
  '+59aFNwYDyjQgKk3auukd7pcegmE2CzPCa0bJ0ZsRAcKkCTJrWo5iDzNhMBWRy' +
  'aMOv5zWSrthlf7G128qvIlpMT0YNY+n/FaOHE73uLrS/g7swl3/qH/BGFG2Hu4' +
  'RlL48eb3lLKqTt2xKHdCs6Cd4RMfJPYnzgvI4BNrFUKsjkcu+WD4OO2A27Pq1n' +
  '50cMchmcaXadJhGrOqH5YmHdOCj5NSHzJYrsW0HPlpuAx/ECMeIZYDh6RMqaFM' +
  '2DXzdKX9NmmyqzJ3o/0lkk/N97gfVRLW5hA29yeAwaCViZNCP8iC9aO0q9fQoj' +
  'oa7NQnAtw==';

const MANIFEST = {
  appVersion: '1.1',
  manifestVersion: 1,
  permissions: [
    'LAUNCH', 'LAUNCH_WEBAPP', 'APP_TO_APP', 'CLOSE', 'TEST_OPEN', 'TEST_PROTECTED',
    'CONTROL_AUDIO', 'CONTROL_DISPLAY', 'CONTROL_INPUT_JOYSTICK',
    'CONTROL_INPUT_MEDIA_RECORDING', 'CONTROL_INPUT_MEDIA_PLAYBACK', 'CONTROL_INPUT_TV',
    'CONTROL_POWER', 'CONTROL_TV_SCREEN', 'READ_APP_STATUS', 'READ_CURRENT_CHANNEL',
    'READ_INPUT_DEVICE_LIST', 'READ_NETWORK_STATE', 'READ_RUNNING_APPS',
    'READ_TV_CHANNEL_LIST', 'WRITE_NOTIFICATION_TOAST', 'READ_POWER_STATE',
    'READ_COUNTRY_INFO', 'CONTROL_INPUT_TEXT', 'CONTROL_MOUSE_AND_KEYBOARD',
    'READ_INSTALLED_APPS', 'READ_SETTINGS',
  ],
  signatures: [{ signature: SIGNATURE, signatureVersion: 1 }],
  signed: {
    appId: 'com.lge.test',
    created: '20140509',
    localizedAppNames: { '': 'LG Remote App', 'ko-KR': '리모컨 앱', 'zxx-XX': 'ЛГ Rэмotэ AПП' },
    localizedVendorNames: { '': 'LG Electronics' },
    permissions: [
      'TEST_SECURE', 'CONTROL_INPUT_TEXT', 'CONTROL_MOUSE_AND_KEYBOARD', 'READ_INSTALLED_APPS',
      'READ_LGE_SDX', 'READ_NOTIFICATIONS', 'SEARCH', 'WRITE_SETTINGS', 'WRITE_NOTIFICATION_ALERT',
      'CONTROL_POWER', 'READ_CURRENT_CHANNEL', 'READ_RUNNING_APPS', 'READ_UPDATE_INFO',
      'UPDATE_FROM_REMOTE_APP', 'READ_LGE_TV_INPUT_EVENTS', 'READ_TV_CURRENT_TIME',
    ],
    serial: '2f930e2d2cfe083771f68e4fe7bb07',
    vendorId: 'com.lge',
  },
};

const STORE = { ip: 'lg.ip', key: 'lg.clientKey' };
const SECURE_PORT = 3001;
const PLAIN_PORT = 3000;

/* ---------- Elementos ---------- */
const $ = (s) => document.querySelector(s);
const statusBtn = $('#status');
const statusText = $('#status-text');
const dialog = $('#settings');
const form = $('#settings-form');
const ipInput = $('#ip');
const certHelp = $('#cert-help');
const certLink = $('#cert-link');
const toastEl = $('#toast');

/* ---------- Estado ---------- */
let ws = null;          // socket principal (SSAP)
let pointer = null;     // socket de botões
let state = 'disconnected';
let msgId = 0;
const pending = new Map();
let reconnectTimer = null;
let manualClose = false;

/* ---------- UI ---------- */
const LABELS = {
  disconnected: 'Desconectado',
  connecting: 'Conectando…',
  pairing: 'Aceite na TV',
  connected: 'Conectado',
};

function setState(s, label) {
  state = s;
  statusBtn.dataset.state = s;
  statusText.textContent = label || LABELS[s];
  document.body.classList.toggle('offline', s !== 'connected');
}

let toastTimer;
function toast(msg, ms = 2600) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

function openSettings(showCertHelp = false) {
  ipInput.value = localStorage.getItem(STORE.ip) || '';
  const ip = ipInput.value.trim();
  certHelp.hidden = !showCertHelp || !ip;
  if (ip) certLink.href = `https://${ip}:${SECURE_PORT}/`;
  if (!dialog.open) dialog.showModal();
}

/* ---------- Conexão ---------- */
function tvUrl(ip) {
  // Página em HTTPS (app instalado) só pode usar wss://. Em http (teste local) usa ws://.
  return location.protocol === 'https:' ? `wss://${ip}:${SECURE_PORT}` : `ws://${ip}:${PLAIN_PORT}`;
}

function connect() {
  const ip = localStorage.getItem(STORE.ip);
  if (!ip) { openSettings(); return; }

  clearTimeout(reconnectTimer);
  closeSockets();
  manualClose = false;
  setState('connecting');

  let opened = false;
  try {
    ws = new WebSocket(tvUrl(ip));
  } catch (e) {
    setState('disconnected');
    openSettings(true);
    return;
  }

  ws.onopen = () => {
    opened = true;
    const payload = { forcePairing: false, pairingType: 'PROMPT', manifest: MANIFEST };
    const key = localStorage.getItem(STORE.key);
    if (key) payload['client-key'] = key;
    ws.send(JSON.stringify({ type: 'register', id: 'register_0', payload }));
  };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    handleMessage(msg);
  };

  ws.onerror = () => { /* tratado em onclose */ };

  ws.onclose = () => {
    const wasConnected = state === 'connected';
    ws = null;
    closePointer();
    if (manualClose) return;
    setState('disconnected');
    if (!opened) {
      // Nunca abriu: certificado não aceito, IP errado ou TV desligada.
      openSettings(true);
    } else if (wasConnected && document.visibilityState === 'visible') {
      reconnectTimer = setTimeout(connect, 1500);
    }
  };
}

function handleMessage(msg) {
  if (msg.id === 'register_0') {
    if (msg.type === 'response' && msg.payload && msg.payload.pairingType === 'PROMPT') {
      setState('pairing');
      toast('Confirme o pedido de conexão na tela da TV.', 6000);
      return;
    }
    if (msg.type === 'registered') {
      const key = msg.payload && msg.payload['client-key'];
      if (key) localStorage.setItem(STORE.key, key);
      setState('connected');
      if (dialog.open) dialog.close();
      openPointer();
      return;
    }
    if (msg.type === 'error') {
      localStorage.removeItem(STORE.key);
      setState('disconnected', 'Pareamento recusado');
      toast('A TV recusou a conexão. Toque em Conectar para tentar de novo.', 5000);
      return;
    }
  }

  const cb = pending.get(msg.id);
  if (cb) {
    pending.delete(msg.id);
    cb(msg);
  }
}

function request(uri, payload) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN || state !== 'connected') {
      reject(new Error('offline'));
      return;
    }
    const id = `req_${++msgId}`;
    pending.set(id, (msg) => (msg.type === 'error' ? reject(new Error(msg.error)) : resolve(msg.payload)));
    ws.send(JSON.stringify({ type: 'request', id, uri, ...(payload ? { payload } : {}) }));
    setTimeout(() => { if (pending.delete(id)) reject(new Error('timeout')); }, 5000);
  });
}

async function openPointer() {
  try {
    const res = await request('ssap://com.webos.service.networkinput/getPointerInputSocket');
    let path = res.socketPath;
    if (location.protocol === 'https:' && path.startsWith('ws:')) {
      path = path.replace(/^ws:/, 'wss:').replace(`:${PLAIN_PORT}/`, `:${SECURE_PORT}/`);
    }
    pointer = new WebSocket(path);
    pointer.onclose = () => { pointer = null; };
  } catch (e) {
    toast('Não foi possível ativar os direcionais.');
  }
}

function closePointer() {
  if (pointer) { pointer.onclose = null; pointer.close(); pointer = null; }
}

function closeSockets() {
  manualClose = true;
  closePointer();
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
  pending.clear();
}

/* ---------- Comandos ---------- */
function sendButton(name) {
  if (pointer && pointer.readyState === WebSocket.OPEN) {
    pointer.send(`type:button\nname:${name}\n\n`);
    return true;
  }
  if (state === 'connected') openPointer();
  return false;
}

function sendVolume(dir) {
  request(dir === 'up' ? 'ssap://audio/volumeUp' : 'ssap://audio/volumeDown').catch(() => {});
  return state === 'connected';
}

/* ---------- Toque com repetição ao segurar ---------- */
function bindPress(el, action) {
  let delay, repeat;
  const stop = () => {
    clearTimeout(delay);
    clearInterval(repeat);
    el.classList.remove('pressed');
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (state !== 'connected') {
      toast(state === 'pairing' ? 'Confirme o pedido na TV.' : 'TV desconectada. Toque no status para conectar.');
      return;
    }
    el.setPointerCapture(e.pointerId);
    el.classList.add('pressed');
    if (navigator.vibrate) navigator.vibrate(12);
    action();
    delay = setTimeout(() => { repeat = setInterval(action, 140); }, 450);
  });
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  el.addEventListener('lostpointercapture', stop);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

document.querySelectorAll('[data-key]').forEach((el) => bindPress(el, () => sendButton(el.dataset.key)));
document.querySelectorAll('[data-vol]').forEach((el) => bindPress(el, () => sendVolume(el.dataset.vol)));

/* ---------- Configurações ---------- */
$('#btn-settings').addEventListener('click', () => openSettings(false));
statusBtn.addEventListener('click', () => {
  if (state === 'connected') return;
  if (localStorage.getItem(STORE.ip)) connect(); else openSettings();
});

ipInput.addEventListener('input', () => {
  const ip = ipInput.value.trim();
  certLink.href = `https://${ip}:${SECURE_PORT}/`;
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const ip = ipInput.value.trim();
  if (!ipInput.checkValidity()) { ipInput.reportValidity(); return; }
  if (ip !== localStorage.getItem(STORE.ip)) localStorage.removeItem(STORE.key);
  localStorage.setItem(STORE.ip, ip);
  certHelp.hidden = true;
  connect();
});

$('#btn-forget').addEventListener('click', () => {
  closeSockets();
  localStorage.removeItem(STORE.key);
  setState('disconnected');
  toast('Pareamento apagado. A TV pedirá confirmação de novo.');
});

/* ---------- Ciclo de vida ---------- */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state === 'disconnected' && localStorage.getItem(STORE.ip)) {
    connect();
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

setState('disconnected');
connect();
