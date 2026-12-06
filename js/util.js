export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
export const pad = (n, len = 2) => String(n).padStart(len, '0');

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val === null || val === undefined || val === false) continue;
    if (key === 'class') el.className = val;
    else if (key === 'style') Object.assign(el.style, val);
    else if (key === 'text') el.textContent = val;
    else if (key.startsWith('on') && typeof val === 'function') el.addEventListener(key.slice(2), val);
    else if (key === 'value') el.value = val;
    else if (val === true) el.setAttribute(key, '');
    else el.setAttribute(key, val);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function icon(name, size) {
  return h('span', { class: 'material-symbols-outlined' + (size ? ' ic-' + size : ''), 'aria-hidden': 'true', text: name });
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const x = Array.from(b, (v) => pad(v.toString(16)));
  return `${x.slice(0, 4).join('')}-${x.slice(4, 6).join('')}-${x.slice(6, 8).join('')}-${x.slice(8, 10).join('')}-${x.slice(10).join('')}`;
}

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function today() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function isoOf(y, m, d) {
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

export function parseBR(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text || '').trim());
  if (!m) return null;
  const d = +m[1], mo = +m[2], y = +m[3];
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  if (y < 1900 || y > 2100) return null;
  return isoOf(y, mo, d);
}

export function formatBR(iso, short = false) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return short ? `${d}/${m}` : `${d}/${m}/${y}`;
}

export function ageOf(iso, now = today()) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age--;
  return age >= 0 ? age : null;
}

export function daysToBirthday(iso, now = today()) {
  if (!iso) return null;
  const [, m, d] = iso.split('-').map(Number);
  let next = new Date(now.getFullYear(), m - 1, d);
  if (next < now) next = new Date(now.getFullYear() + 1, m - 1, d);
  return Math.round((next - now) / 86400000);
}

export function ageText(iso) {
  const a = ageOf(iso);
  return a === null ? '--' : `${a} anos`;
}

export function birthdayText(iso) {
  const days = daysToBirthday(iso);
  if (days === null) return '--';
  const dm = formatBR(iso, true);
  if (days === 0) return `${dm} · Hoje`;
  return `${dm} · ${days === 1 ? 'Falta 1 dia' : `Faltam ${days} dias`}`;
}

export function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] || 'Sem nome';
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

export function maskDate(input) {
  input.addEventListener('input', () => {
    const digits = input.value.replace(/\D/g, '').slice(0, 8);
    let out = digits.slice(0, 2);
    if (digits.length > 2) out += '/' + digits.slice(2, 4);
    if (digits.length > 4) out += '/' + digits.slice(4);
    input.value = out;
  });
}

export function codeNum(code) {
  const m = /(\d+)$/.exec(code || '');
  return m ? +m[1] : 0;
}

let statusTimer = null;
export function setStatus(text, kind = 'info', hold = 6000) {
  const el = $('#status-msg');
  if (!el) return;
  el.textContent = text;
  el.className = 't-label-sm' + (kind === 'info' ? '' : ' ' + kind);
  clearTimeout(statusTimer);
  if (hold) {
    statusTimer = setTimeout(() => {
      el.textContent = 'SISTEMA PRONTO';
      el.className = 't-label-sm';
    }, hold);
  }
}

let modalState = null;
export const isModalOpen = () => modalState !== null;

export function openModal({ title, body, actions = [], onClose }) {
  closeModal();
  const root = $('#modal-root');
  const close = () => closeModal();
  const foot = h('div', { class: 'modal-foot' });
  for (const a of actions) {
    if (a.spacer) { foot.append(h('span', { class: 'spacer' })); continue; }
    const cls = a.primary ? 'btn-primary t-label-md' : 'btn t-label-md' + (a.danger ? ' danger' : '');
    foot.append(h('button', { type: 'button', class: cls, onclick: () => a.onClick(close), text: a.label }));
  }
  const panel = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' },
      h('span', { class: 't-label-md up wide', text: title }),
      h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Fechar', onclick: close }, icon('close', 16))),
    h('div', { class: 'modal-body' }, body),
    actions.length ? foot : null);
  const back = h('div', { class: 'modal-back' }, panel);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  };
  document.addEventListener('keydown', onKey, true);
  root.append(back);
  requestAnimationFrame(() => back.classList.add('show'));
  const first = panel.querySelector('input, select, textarea');
  if (first) setTimeout(() => first.focus(), 30);
  modalState = { back, onKey, onClose };
  return { close, panel };
}

export function closeModal() {
  if (!modalState) return;
  const { back, onKey, onClose } = modalState;
  modalState = null;
  document.removeEventListener('keydown', onKey, true);
  back.remove();
  if (onClose) onClose();
}

export function fieldRow(label, control) {
  return h('label', { class: 'lbl-col' }, h('span', { class: 't-label-sm mute up', text: label }), control);
}

export function typingTarget(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}
