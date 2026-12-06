import { store } from './store.js';
import { isConfigured, MAX_ATTEMPTS, LOCKOUT_MS } from './config.js';
import { $, pad } from './util.js';

const TOKENS = [
  '0x8F4A', 'ARQ-05', 'LAT -12.26', 'SHA-256', 'LON -38.51', '0x3C9E',
  'NODE-01', 'RSA-4096', 'KEY-05', 'SYS-OK', '0xA17D', 'SEC-05',
  'UTC 19:50', 'HASH-9F', 'AES-GCM', '0x004B', 'BLK-08', 'PING 04ms'
];

const CONTINENTS = [
  [[68, -165], [70, -130], [60, -100], [52, -60], [44, -66], [30, -81], [25, -80], [20, -87], [15, -92], [20, -105], [32, -117], [48, -125], [60, -148], [68, -165]],
  [[11, -74], [10, -62], [2, -50], [-6, -35], [-16, -39], [-24, -46], [-35, -56], [-54, -68], [-44, -74], [-18, -71], [-4, -81], [11, -74]],
  [[36, -9], [44, -2], [52, 4], [60, 10], [70, 26], [64, 40], [45, 38], [38, 24], [36, 10], [36, -9]],
  [[35, -6], [32, 12], [30, 32], [12, 44], [2, 45], [-12, 40], [-26, 33], [-34, 18], [-20, 13], [-5, 10], [6, -10], [18, -16], [35, -6]],
  [[68, 40], [72, 95], [68, 140], [62, 170], [50, 142], [35, 130], [22, 114], [10, 105], [1, 103], [12, 80], [24, 66], [30, 48], [42, 40], [68, 40]],
  [[-12, 130], [-14, 142], [-26, 153], [-38, 146], [-34, 115], [-20, 118], [-12, 130]]
];

const LOCK_KEY = 'archive05.lock';

export function initAuthStage({ onAuthenticated }) {
  const stage = $('#auth-stage');
  const teleCanvas = $('#telemetry-canvas');
  const globeCanvas = $('#globe-canvas');
  const ptrBadge = $('#ptr-badge');
  const ptrCoords = $('#ptr-coords');
  const footerCoords = $('#footer-coords');
  const consoleEl = $('#login-console');
  const form = $('#login-form');
  const emailInput = $('#operator-id');
  const keyInput = $('#operator-key');
  const toggleBtn = $('#toggle-key');
  const unlockBtn = $('#unlock-btn');
  const unlockLabel = $('#unlock-label');
  const statusBox = $('#auth-status');
  const statusText = $('#auth-status-text');
  const statusIcon = $('#auth-status-icon');

  const tCtx = teleCanvas.getContext('2d');
  const gCtx = globeCanvas.getContext('2d');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let width = 0;
  let height = 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const mouse = { x: 164, y: 288, active: true, overConsole: false };
  let columns = [];
  let globeAngle = 0.55;
  let targetTilt = 0.22;
  let currentTilt = 0.22;
  let raf = 0;
  let running = false;
  let lockTimer = 0;

  $('#footer-date').textContent = `SESSÃO ÚNICA · ${new Date().toLocaleDateString('pt-BR')}`;
  $('#mode-label').textContent = isConfigured ? 'MEM: ISOLATED' : 'MEM: ISOLATED · DEMO';
  if (!isConfigured) {
    emailInput.value = 'operador.05@archive05.internal';
    keyInput.value = 'demo-archive-05';
    showStatus('MODO DEMONSTRAÇÃO · SUPABASE NÃO CONFIGURADO', 'mute');
  }

  function showStatus(text, kind) {
    statusBox.classList.add('show');
    statusBox.className = 'auth-msg show ' + (kind === 'ok' ? 'ok' : kind === 'err' ? 'err' : 'mute');
    statusIcon.textContent = kind === 'ok' ? 'verified' : kind === 'err' ? 'error' : 'info';
    statusText.textContent = text;
  }

  function lockState() {
    try { return JSON.parse(localStorage.getItem(LOCK_KEY)) || { fails: 0, until: 0 }; } catch { return { fails: 0, until: 0 }; }
  }
  const saveLock = (v) => localStorage.setItem(LOCK_KEY, JSON.stringify(v));

  function tickLock() {
    clearInterval(lockTimer);
    const run = () => {
      const st = lockState();
      const left = st.until - Date.now();
      if (left <= 0) {
        clearInterval(lockTimer);
        unlockBtn.disabled = false;
        unlockLabel.textContent = 'AUTENTICAR ACESSO';
        if (st.until) { saveLock({ fails: 0, until: 0 }); statusBox.classList.remove('show'); }
        return;
      }
      unlockBtn.disabled = true;
      unlockLabel.textContent = `TERMINAL BLOQUEADO · ${pad(Math.ceil(left / 1000))}s`;
      showStatus('TENTATIVAS EXCEDIDAS · AGUARDE O DESBLOQUEIO', 'err');
    };
    run();
    lockTimer = setInterval(run, 500);
  }

  toggleBtn.addEventListener('click', () => {
    const hidden = keyInput.type === 'password';
    keyInput.type = hidden ? 'text' : 'password';
    toggleBtn.firstElementChild.textContent = hidden ? 'visibility_off' : 'visibility';
    toggleBtn.setAttribute('aria-label', hidden ? 'Ocultar chave' : 'Mostrar chave');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const st = lockState();
    if (st.until > Date.now()) { tickLock(); return; }
    const email = emailInput.value.trim();
    const key = keyInput.value;
    if (!email || !key) { showStatus('INFORME E-MAIL E CHAVE CRIPTOGRÁFICA', 'err'); return; }

    unlockBtn.disabled = true;
    unlockLabel.textContent = 'VERIFICANDO...';
    showStatus('VALIDANDO CREDENCIAIS...', 'mute');
    const res = await store.signIn(email, key);

    if (!res.ok) {
      const fails = st.fails + 1;
      if (fails >= MAX_ATTEMPTS) saveLock({ fails: 0, until: Date.now() + LOCKOUT_MS });
      else saveLock({ fails, until: 0 });
      keyInput.value = '';
      unlockBtn.disabled = false;
      unlockLabel.textContent = 'AUTENTICAR ACESSO';
      showStatus(`${res.error} · TENTATIVA ${fails}/${MAX_ATTEMPTS}`, 'err');
      if (fails >= MAX_ATTEMPTS) tickLock();
      return;
    }

    saveLock({ fails: 0, until: 0 });
    keyInput.value = '';
    unlockLabel.textContent = 'ACESSO LIBERADO';
    showStatus('CHAVE VALIDADA · CARREGANDO ARCHIVE-05...', 'ok');
    try {
      await onAuthenticated();
    } catch (err) {
      console.error(err);
      unlockBtn.disabled = false;
      unlockLabel.textContent = 'AUTENTICAR ACESSO';
      showStatus('FALHA AO CARREGAR O QUADRO · ' + (err.message || 'ERRO DESCONHECIDO').toUpperCase(), 'err');
    }
  });

  function buildColumns() {
    columns = [];
    const colSpacing = 74;
    const rowSpacing = 26;
    const leftLimit = width * 0.24;
    const rightStart = width * 0.76;
    for (let x = 22; x < width - 22; x += colSpacing) {
      if (x > leftLimit && x < rightStart) continue;
      const speed = 0.16 + ((x * 7) % 10) * 0.015;
      const rows = [];
      const count = Math.ceil(height / rowSpacing) + 2;
      for (let r = 0; r < count; r++) rows.push({ y: r * rowSpacing, text: TOKENS[(Math.floor(x) + r * 3) % TOKENS.length] });
      columns.push({ x, speed, rows });
    }
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    width = rect.width;
    height = rect.height;
    for (const c of [teleCanvas, globeCanvas]) { c.width = width * dpr; c.height = height * dpr; }
    tCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildColumns();
  }

  function project(latDeg, lonDeg, rotY, tiltX, cx, cy, radius) {
    const lat = (latDeg * Math.PI) / 180;
    const lon = (lonDeg * Math.PI) / 180 + rotY;
    const x0 = radius * Math.cos(lat) * Math.sin(lon);
    const y0 = -radius * Math.sin(lat);
    const z0 = radius * Math.cos(lat) * Math.cos(lon);
    const y1 = y0 * Math.cos(tiltX) - z0 * Math.sin(tiltX);
    const z1 = y0 * Math.sin(tiltX) + z0 * Math.cos(tiltX);
    return { x: cx + x0, y: cy + y1, z: z1 };
  }

  function drawTelemetry() {
    tCtx.clearRect(0, 0, width, height);
    tCtx.font = '10px "JetBrains Mono", monospace';
    tCtx.textBaseline = 'middle';
    const cx = width / 2;
    const cy = height / 2;
    const clearRadius = Math.min(width, height) * 0.34;
    const rowWrap = height + 40;

    for (const col of columns) {
      for (const item of col.rows) {
        if (!reduceMotion) item.y -= col.speed;
        if (item.y < -20) item.y = rowWrap - 20;
        const dist = Math.hypot(col.x - cx, item.y - cy);
        if (dist < clearRadius) continue;
        const edgeFade = Math.min(1, Math.max(0, (dist - clearRadius) / 90));
        let drawX = col.x;
        let color = `rgba(139, 149, 165, ${(0.14 * edgeFade).toFixed(3)})`;
        let label = item.text;
        if (mouse.active && !mouse.overConsole) {
          const dx = col.x - mouse.x;
          const dy = item.y - mouse.y;
          const d = Math.hypot(dx, dy);
          if (d < 130) {
            const strength = 1 - d / 130;
            drawX += (dx >= 0 ? 1 : -1) * strength * 10;
            color = `rgba(59, 130, 246, ${((0.22 + strength * 0.65) * edgeFade).toFixed(3)})`;
            if (d < 55 && Math.random() < 0.08) label = TOKENS[Math.floor(Math.random() * TOKENS.length)];
          }
        }
        tCtx.fillStyle = color;
        tCtx.fillText(label, drawX, item.y);
      }
    }
  }

  function strokeProjected(points, test, tilt, cx, cy, radius) {
    gCtx.beginPath();
    let started = false;
    for (const [lat, lon] of points) {
      const p = project(lat, lon, globeAngle, tilt, cx, cy, radius);
      if (test(p)) {
        if (!started) { gCtx.moveTo(p.x, p.y); started = true; } else gCtx.lineTo(p.x, p.y);
      } else started = false;
    }
    gCtx.stroke();
  }

  function drawGlobe() {
    gCtx.clearRect(0, 0, width, height);
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width * 0.25, height * 0.39, 285);
    if (!reduceMotion) globeAngle += 0.0022;
    currentTilt += (targetTilt - currentTilt) * 0.06;

    gCtx.beginPath();
    gCtx.arc(cx, cy, radius, 0, Math.PI * 2);
    gCtx.strokeStyle = '#1E3A8A';
    gCtx.lineWidth = 1;
    gCtx.stroke();

    const front = (p) => p.z > 0;
    for (let lon = -180; lon < 180; lon += 20) {
      const pts = [];
      for (let lat = -84; lat <= 84; lat += 6) pts.push([lat, lon]);
      gCtx.strokeStyle = 'rgba(37, 99, 235, 0.24)';
      strokeProjected(pts, front, currentTilt, cx, cy, radius);
    }
    for (let lat = -60; lat <= 60; lat += 20) {
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 6) pts.push([lat, lon]);
      gCtx.strokeStyle = lat === 0 ? 'rgba(30, 58, 138, 0.7)' : 'rgba(37, 99, 235, 0.22)';
      strokeProjected(pts, front, currentTilt, cx, cy, radius);
    }
    gCtx.strokeStyle = '#1E3A8A';
    gCtx.lineWidth = 1.1;
    for (const poly of CONTINENTS) strokeProjected(poly, (p) => p.z > -radius * 0.08, currentTilt, cx, cy, radius);
  }

  stage.addEventListener('mousemove', (e) => {
    const rect = stage.getBoundingClientRect();
    mouse.x = e.clientX - rect.left;
    mouse.y = e.clientY - rect.top;
    mouse.active = true;
    const c = consoleEl.getBoundingClientRect();
    mouse.overConsole = e.clientX >= c.left && e.clientX <= c.right && e.clientY >= c.top && e.clientY <= c.bottom;
    const nx = mouse.x / width - 0.5;
    const ny = mouse.y / height - 0.5;
    targetTilt = 0.22 + ny * 0.28;
    globeAngle += nx * 0.004;
    const rx = Math.round(mouse.x);
    const ry = Math.round(mouse.y);
    ptrCoords.textContent = `PTR // X:${rx} Y:${ry}`;
    footerCoords.textContent = `X: ${rx.toFixed(2)} // Y: ${ry.toFixed(2)}`;
    if (!mouse.overConsole) {
      ptrBadge.style.left = Math.min(width - 140, Math.max(16, rx + 14)) + 'px';
      ptrBadge.style.top = Math.min(height - 36, Math.max(16, ry - 12)) + 'px';
    }
  });
  stage.addEventListener('mouseleave', () => { mouse.active = false; });

  ptrBadge.style.left = '164px';
  ptrBadge.style.top = '288px';
  window.addEventListener('resize', () => { if (running) resize(); });

  function tick() {
    if (!running) return;
    drawTelemetry();
    drawGlobe();
    raf = requestAnimationFrame(tick);
  }

  return {
    start() {
      if (running) return;
      running = true;
      resize();
      keyInput.value = isConfigured ? '' : 'demo-archive-05';
      unlockBtn.disabled = false;
      unlockLabel.textContent = 'AUTENTICAR ACESSO';
      if (isConfigured) statusBox.classList.remove('show');
      if (lockState().until > Date.now()) tickLock();
      tick();
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    }
  };
}
