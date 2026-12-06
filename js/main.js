import { store } from './store.js';
import { isConfigured, IDLE_LOCK_MS } from './config.js';
import { $, $$, setStatus, closeModal } from './util.js';
import { initAuthStage } from './auth-stage.js';
import { initCanvasEngine } from './canvas-engine.js';
import { initInspector } from './inspector-drawer.js';
import { initRegistration } from './registration-station.js';

const viewAuth = $('#view-auth');
const viewApp = $('#view-app');
const tabs = { radar: $('#tab-radar'), add: $('#tab-add') };
const panes = { radar: $('#pane-radar'), add: $('#pane-add') };

let currentTab = 'radar';
let lastActivity = Date.now();
let inApp = false;

const inspector = initInspector();
const registration = initRegistration({
  onDone(contact) {
    showTab('radar');
    store.select(contact.id);
    setTimeout(() => engine.centerOn(contact.id), 280);
  }
});
const engine = initCanvasEngine({ onOpenRegistration: showTab, onLock: lock });
const auth = initAuthStage({ onAuthenticated: enterApp });

function showTab(name) {
  currentTab = name;
  for (const key of Object.keys(tabs)) {
    const on = key === name;
    tabs[key].setAttribute('aria-selected', String(on));
    tabs[key].tabIndex = on ? 0 : -1;
    panes[key].classList.toggle('is-active', on);
  }
  if (name === 'radar') engine.onShow();
  else registration.onShow();
}

Object.entries(tabs).forEach(([name, el]) => {
  el.addEventListener('click', () => showTab(name));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const next = name === 'radar' ? 'add' : 'radar';
      showTab(next);
      tabs[next].focus();
    }
  });
});

async function enterApp() {
  await store.load();
  $('#status-mode').textContent = isConfigured ? 'MODO SUPABASE' : 'MODO LOCAL // DEMONSTRAÇÃO';
  inApp = true;
  lastActivity = Date.now();
  viewAuth.classList.remove('is-active');
  auth.stop();
  viewApp.classList.add('is-active');
  showTab('radar');
  const first = store.state.contacts[0];
  if (first) store.select(first.id);
  setStatus(isConfigured ? 'SESSÃO AUTENTICADA // BASE SINCRONIZADA' : 'MODO DEMONSTRAÇÃO // DADOS GRAVADOS NESTE NAVEGADOR', 'ok');
}

async function lock(reason) {
  if (!inApp && !reason) return;
  inApp = false;
  closeModal();
  await store.signOut();
  inspector.reset();
  engine.reset();
  registration.reset();
  viewApp.classList.remove('is-active');
  viewAuth.classList.add('is-active');
  auth.start();
}

$('#lock-btn').addEventListener('click', () => lock());
store.on('locked', () => { if (inApp) lock('remote'); });

['pointerdown', 'keydown', 'wheel'].forEach((evt) =>
  document.addEventListener(evt, () => { lastActivity = Date.now(); }, { passive: true, capture: true }));
setInterval(() => {
  if (inApp && Date.now() - lastActivity > IDLE_LOCK_MS) lock('idle');
}, 15000);

window.addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
  setStatus(`ERRO // ${(e.reason && e.reason.message ? e.reason.message : 'FALHA INESPERADA').toUpperCase()}`, 'err', 10000);
});

(async function boot() {
  let unlocked = false;
  try {
    unlocked = await store.init();
  } catch (err) {
    console.error(err);
  }
  if (unlocked) {
    try { await enterApp(); return; } catch (err) { console.error(err); }
  }
  auth.start();
})();
