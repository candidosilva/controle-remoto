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

const STORE = { ip: 'lg.ip', key: 'lg.clientKey', port: 'lg.port', subnet: 'lg.subnet' };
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
// Tenta primeiro a porta segura (wss 3001). Se falhar, tenta a porta 3000 sem
// criptografia — o Chrome permite isso para IPs da rede local quando o usuário
// concede a permissão "Acessar dispositivos na rede local".
function tvUrls(ip) {
  const urls = [`wss://${ip}:${SECURE_PORT}`, `ws://${ip}:${PLAIN_PORT}`];
  const last = localStorage.getItem(STORE.port); // a que funcionou da última vez vem primeiro
  return last === urls[1] ? [urls[1], urls[0]] : urls;
}
let secureLink = true; // qual porta a conexão atual usa

function connect(attempt = 0) {
  const ip = localStorage.getItem(STORE.ip);
  if (!ip) { openSettings(); return; }

  const urls = tvUrls(ip);
  clearTimeout(reconnectTimer);
  closeSockets();
  manualClose = false;
  setState('connecting');

  const failed = () => {
    if (attempt + 1 < urls.length) { connect(attempt + 1); return; }
    setState('disconnected');
    openSettings(true); // certificado não aceito, IP errado ou TV desligada
  };

  let opened = false;
  secureLink = urls[attempt].startsWith('wss:');
  try {
    ws = new WebSocket(urls[attempt]);
  } catch (e) {
    ws = null;
    failed();
    return;
  }

  // TV desligada pode deixar o socket "pendurado" por muito tempo.
  const giveUp = setTimeout(() => {
    if (opened || !ws) return;
    ws.onclose = null;
    ws.close();
    ws = null;
    failed();
  }, 4000);

  ws.onopen = () => {
    clearTimeout(giveUp);
    localStorage.setItem(STORE.port, urls[attempt]);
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
    clearTimeout(giveUp);
    const wasConnected = state === 'connected';
    ws = null;
    closePointer();
    if (manualClose) return;
    if (!opened) { failed(); return; }
    setState('disconnected');
    if (wasConnected && document.visibilityState === 'visible') {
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
    if (secureLink && path.startsWith('ws:')) {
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

function useIp(ip) {
  if (ip !== localStorage.getItem(STORE.ip)) {
    localStorage.removeItem(STORE.key);
    localStorage.removeItem(STORE.port);
  }
  localStorage.setItem(STORE.ip, ip);
  ipInput.value = ip;
  certLink.href = `https://${ip}:${SECURE_PORT}/`;
  certHelp.hidden = true;
  connect();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const ip = ipInput.value.trim();
  if (!ip || !ipInput.checkValidity()) {
    $('#manual').open = true;
    ipInput.focus();
    toast('Digite o IP da TV ou toque em "Procurar TV no Wi-Fi".');
    return;
  }
  useIp(ip);
});

/* =========================================================================
 * Busca da TV na rede
 *
 * O navegador não consegue usar SSDP/mDNS (a "descoberta" que apps nativos
 * usam), nem sabe o IP do próprio celular. Então:
 *  1. Descobre a faixa da rede testando os roteadores mais comuns (x.x.x.1).
 *  2. Testa os 254 endereços dessa faixa nas portas da TV LG (3000/3001).
 * Requer a permissão do Chrome "Acessar dispositivos na rede local".
 * ========================================================================= */
const COMMON_SUBNETS = [
  '192.168.0', '192.168.1', '192.168.15', '192.168.100', '10.0.0', '192.168.2',
  '192.168.3', '192.168.10', '192.168.18', '192.168.25', '192.168.43', '192.168.50',
  '192.168.68', '192.168.86', '192.168.88', '192.168.31', '192.168.8', '192.168.5',
  '10.0.1', '10.1.1', '172.16.0',
];

const scanBtn = $('#btn-scan');
const scanStatus = $('#scan-status');
const scanBar = $('#scan-bar');
const scanText = $('#scan-text');
const scanList = $('#scan-results');
const subnetInput = $('#subnet');
let scanning = false;

// Requisição HTTP "cega": só interessa se o aparelho respondeu e em quanto tempo.
function probeHttp(url, ms) {
  const ctrl = new AbortController();
  const t0 = performance.now();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal, targetAddressSpace: 'local' })
    .then(
      () => ({ ok: true, ms: performance.now() - t0 }),
      () => ({ ok: false, timedOut: ctrl.signal.aborted, ms: performance.now() - t0 }),
    )
    .finally(() => clearTimeout(timer));
}

function probeWs(url, ms) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let sock;
    const done = (r) => {
      clearTimeout(timer);
      if (sock) { sock.onopen = sock.onclose = sock.onerror = null; try { sock.close(); } catch {} }
      resolve({ ...r, ms: performance.now() - t0 });
    };
    const timer = setTimeout(() => done({ open: false, timedOut: true }), ms);
    try { sock = new WebSocket(url); } catch { done({ open: false }); return; }
    sock.onopen = () => done({ open: true });
    sock.onclose = () => done({ open: false });
  });
}

// Nota: 3 = é TV LG com certeza, 2 = muito provável, 1 = algum aparelho respondeu.
async function probeHost(ip) {
  const [wss, ws3000, h3000, h3001] = await Promise.all([
    probeWs(`wss://${ip}:${SECURE_PORT}`, 1800),
    probeWs(`ws://${ip}:${PLAIN_PORT}`, 1800),
    probeHttp(`http://${ip}:${PLAIN_PORT}/`, 1800),
    probeHttp(`http://${ip}:${SECURE_PORT}/`, 1800),
  ]);
  if (wss.open || ws3000.open) return { ip, score: 3 };
  if (h3000.ok || h3001.ok) return { ip, score: 2 };
  // Resposta rápida (recusa/erro de certificado) = existe um aparelho nesse IP.
  const alive = [wss, ws3000, h3000, h3001].some((r) => !r.timedOut && r.ms < 900);
  return alive ? { ip, score: 1 } : null;
}

async function pool(items, size, fn, onEach) {
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const item = items[i++];
      const r = await fn(item);
      onEach(item, r);
    }
  };
  await Promise.all(Array.from({ length: size }, worker));
}

// 'granted' | 'prompt' | 'denied' | 'unknown'
async function localNetworkPermission() {
  for (const name of ['local-network', 'local-network-access']) {
    try {
      const p = await navigator.permissions.query({ name });
      return p.state;
    } catch { /* nome não suportado neste navegador */ }
  }
  return 'unknown';
}

const BLOCKED_MSG = 'Este navegador bloqueou o acesso à rede local. Use o Chrome atualizado no Android ou digite o IP manualmente.';

async function findSubnets(permission) {
  const typed = subnetInput.value.trim();
  if (typed) {
    if (!subnetInput.checkValidity()) throw new Error('Rede inválida. Use o formato 192.168.0');
    localStorage.setItem(STORE.subnet, typed);
    return [typed];
  }
  localStorage.removeItem(STORE.subnet);

  const saved = localStorage.getItem(STORE.ip);
  const candidates = [...new Set([saved && saved.split('.').slice(0, 3).join('.'), ...COMMON_SUBNETS].filter(Boolean))];

  // Primeiro teste sozinho: é ele que faz o Chrome mostrar o pedido de permissão.
  scanText.textContent = 'Se o Chrome pedir acesso à rede local, toque em Permitir…';
  const waitMs = permission === 'prompt' ? 30000 : permission === 'granted' ? 1500 : 5000;
  const first = await probeHttp(`http://${candidates[0]}.1/`, waitMs);

  scanText.textContent = 'Identificando a sua rede Wi-Fi…';
  const results = await Promise.all(candidates.slice(1).map(async (p) => {
    const [a, b] = await Promise.all([probeHttp(`http://${p}.1/`, 1500), probeHttp(`http://${p}.254/`, 1500)]);
    return { p, ok: a.ok || b.ok, fast: (!a.timedOut && a.ms < 500) || (!b.timedOut && b.ms < 500) };
  }));
  results.unshift({ p: candidates[0], ok: first.ok, fast: !first.timedOut && first.ms < 500 });

  const found = results.filter((r) => r.ok).map((r) => r.p);
  if (found.length) return found.slice(0, 2);
  const fast = results.filter((r) => r.fast).map((r) => r.p);
  // Tudo falhou instantaneamente = o navegador está bloqueando, não são roteadores.
  if (fast.length === results.length) throw new Error(BLOCKED_MSG);
  if (fast.length) return fast.slice(0, 2);
  return saved ? [candidates[0]] : [];
}

function renderResults(found) {
  scanList.innerHTML = '';
  const tvs = found.filter((f) => f.score >= 2);
  const others = found.filter((f) => f.score === 1);
  const add = (title, items, cls, sub) => {
    if (!items.length) return;
    const h = document.createElement('li');
    h.className = 'group';
    h.textContent = title;
    scanList.append(h);
    for (const f of items) {
      const li = document.createElement('li');
      li.className = cls;
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<span>${f.ip}</span><small>${sub}</small>`;
      b.addEventListener('click', () => useIp(f.ip));
      li.append(b);
      scanList.append(li);
    }
  };
  add('TV LG encontrada', tvs, 'tv', 'Conectar');
  add(tvs.length ? 'Outros aparelhos' : 'Aparelhos na rede (um deles pode ser a TV)', others, '', 'Tentar');
  scanList.hidden = !found.length;
}

async function scan() {
  if (scanning) return;
  scanning = true;
  scanBtn.disabled = true;
  scanStatus.hidden = false;
  scanList.hidden = true;
  certHelp.hidden = true;
  scanBar.style.width = '0';

  try {
    const permission = await localNetworkPermission();
    if (permission === 'denied') {
      throw new Error('O acesso à rede local está bloqueado. Libere em: ⋮ → Configurações → Configurações do site → Rede local.');
    }
    const subnets = await findSubnets(permission);
    if (!subnets.length) {
      throw new Error('Não consegui identificar a rede. Abra "Digitar IP manualmente" e informe a rede (ex.: 192.168.0).');
    }

    const ips = subnets.flatMap((p) => Array.from({ length: 254 }, (_, i) => `${p}.${i + 1}`));
    const found = [];
    let done = 0;
    scanText.textContent = `Procurando a TV em ${subnets.map((s) => s + '.x').join(' e ')}…`;

    await pool(ips, 32, probeHost, (ip, r) => {
      done++;
      scanBar.style.width = `${(done / ips.length) * 100}%`;
      if (r) {
        found.push(r);
        found.sort((a, b) => b.score - a.score || a.ip.localeCompare(b.ip, undefined, { numeric: true }));
        renderResults(found);
      }
    });

    // Se quase todos "responderam", as falhas rápidas eram bloqueio do navegador.
    if (found.filter((f) => f.score === 1).length > ips.length * 0.6) {
      found.splice(0, found.length, ...found.filter((f) => f.score >= 2));
      renderResults(found);
      if (!found.length) throw new Error(BLOCKED_MSG);
    }

    const tvs = found.filter((f) => f.score >= 2);
    if (tvs.length === 1) {
      scanText.textContent = `TV encontrada em ${tvs[0].ip}. Conectando…`;
      useIp(tvs[0].ip);
    } else if (tvs.length > 1) {
      scanText.textContent = 'Encontrei mais de uma TV. Escolha qual controlar:';
    } else if (found.length) {
      scanText.textContent = 'Não identifiquei a TV com certeza. Toque em um aparelho para tentar (a TV costuma pedir confirmação na tela).';
    } else {
      scanText.textContent = 'Nenhum aparelho respondeu. Confira se a TV está ligada e no mesmo Wi-Fi, ou informe a rede manualmente.';
    }
  } catch (err) {
    scanText.textContent = err.message;
  } finally {
    scanBar.style.width = '100%';
    scanning = false;
    scanBtn.disabled = false;
  }
}

scanBtn.addEventListener('click', scan);
subnetInput.value = localStorage.getItem(STORE.subnet) || '';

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
if (localStorage.getItem(STORE.ip)) {
  connect();
} else {
  openSettings(); // primeira vez: já começa a procurar a TV sozinho
  scan();
}
