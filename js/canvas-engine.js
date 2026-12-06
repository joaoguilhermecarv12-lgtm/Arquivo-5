import { store } from './store.js';
import { $, $$, h, icon, pad, norm, shortName, ageText, daysToBirthday, setStatus, openModal, isModalOpen, fieldRow, typingTarget, debounce } from './util.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SLOT_KEY = 'archive05.slot';
const NODE_W = 88;
const NODE_H = 60;
const BIRTHDAY_WINDOW = 30;
const ZOOM_MIN = 0.35;
const ZOOM_MAX = 2.4;

const SLOT_ACTIONS = {
  center: { label: 'CENTRALIZAR MAPA', icon: 'center_focus_strong' },
  export: { label: 'EXPORTAR BACKUP JSON', icon: 'download' },
  circles: { label: 'ALTERNAR CÍRCULOS', icon: 'radio_button_unchecked' },
  reset: { label: 'RESETAR ZOOM', icon: 'zoom_in_map' },
  register: { label: 'ABRIR CADASTRO', icon: 'person_add' },
  lock: { label: 'TRANCAR SESSÃO', icon: 'lock' }
};

export function initCanvasEngine({ onOpenRegistration, onLock }) {
  const viewport = $('#map-viewport');
  const world = $('#map-world');
  const layerCircles = $('#layer-circles');
  const layerLinks = $('#layer-links');
  const layerLabels = $('#layer-labels');
  const layerNodes = $('#layer-nodes');
  const hudWrap = $('#hud-wrap');
  const hud = $('#hud');
  const hudGhost = $('#hud-ghost');
  const hudPin = $('#hud-pin');
  const searchInput = $('#radar-search');
  const circlesBtn = $('#toggle-circles-btn');
  const camo = $('#camo');

  const cam = { x: 0, y: 0, k: 1 };
  const nodeEls = new Map();
  const circleEls = new Map();
  const linkEls = new Map();
  const labelEls = new Map();
  const tools = { birthdays: false, isolate: false, camo: false };
  const search = { query: '', matches: null };
  let circlesOn = true;
  let fitted = false;
  let userMoved = false;
  let tweenRaf = 0;
  let activeCircleId = null;
  let pinned = false;
  let hudVisible = false;
  let lastMove = performance.now();
  let revealedAt = 0;
  const pointer = { x: 0, y: 0 };
  const originalTitle = document.title;

  const worldPoint = (clientX, clientY) => {
    const r = viewport.getBoundingClientRect();
    return { x: (clientX - r.left - cam.x) / cam.k, y: (clientY - r.top - cam.y) / cam.k };
  };

  function applyCamera() {
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})`;
    viewport.style.backgroundPosition = `${cam.x}px ${cam.y}px`;
    viewport.style.backgroundSize = `${20 * cam.k}px ${20 * cam.k}px`;
    $('#tm-zoom').textContent = `ZOOM ${Math.round(cam.k * 100)}%`;
  }

  function viewSize() {
    const r = viewport.getBoundingClientRect();
    return { w: r.width, h: r.height };
  }

  function zoomAt(clientX, clientY, factor) {
    const r = viewport.getBoundingClientRect();
    const px = clientX - r.left;
    const py = clientY - r.top;
    const nk = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, cam.k * factor));
    const f = nk / cam.k;
    cam.x = px - (px - cam.x) * f;
    cam.y = py - (py - cam.y) * f;
    cam.k = nk;
    applyCamera();
  }

  function contentBounds(ids = null) {
    const list = ids ? store.state.contacts.filter((c) => ids.includes(c.id)) : store.state.contacts;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    list.forEach((c) => {
      minX = Math.min(minX, c.x - 70); maxX = Math.max(maxX, c.x + 70);
      minY = Math.min(minY, c.y - 130); maxY = Math.max(maxY, c.y + 70);
    });
    if (!ids) {
      store.state.sectors.forEach((s) => {
        minX = Math.min(minX, s.x - s.r - 40); maxX = Math.max(maxX, s.x + s.r + 40);
        minY = Math.min(minY, s.y - s.r - 30); maxY = Math.max(maxY, s.y + s.r + 30);
      });
    }
    return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
  }

  function fit() {
    const b = contentBounds();
    const { w, h: vh } = viewSize();
    if (!w || !vh) return;
    if (!b) { cam.x = w / 2; cam.y = vh / 2; cam.k = 1; applyCamera(); return; }
    const bw = b.maxX - b.minX;
    const bh = b.maxY - b.minY;
    const k = Math.min(1, Math.max(ZOOM_MIN, Math.min((w - 140) / bw, (vh - 90) / bh)));
    cam.k = k;
    cam.x = (w - bw * k) / 2 - b.minX * k;
    cam.y = (vh - bh * k) / 2 - b.minY * k;
    applyCamera();
  }

  function centerOn(id, animate = true) {
    const c = store.contact(id);
    if (!c) return;
    const { w, h: vh } = viewSize();
    const target = { x: w / 2 - c.x * cam.k, y: vh / 2 - (c.y - 20) * cam.k };
    if (!animate) { cam.x = target.x; cam.y = target.y; applyCamera(); return; }
    const from = { x: cam.x, y: cam.y };
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 360);
      const e = 1 - Math.pow(1 - t, 3);
      cam.x = from.x + (target.x - from.x) * e;
      cam.y = from.y + (target.y - from.y) * e;
      applyCamera();
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }

  function buildNode(c) {
    const el = h('div', { class: 'folder-node', role: 'button', tabindex: '0', 'data-id': c.id },
      h('div', { class: 'fn-photo' }, h('div', { class: 'photo-frame' })),
      h('div', { class: 'fn-body' },
        h('div', { class: 'finder-folder-back fn-tab' }),
        h('div', { class: 'finder-folder-back fn-back' }),
        h('div', { class: 'fn-paper' }),
        h('div', { class: 'finder-folder-front fn-front' }, h('span', { class: 'fn-code' }))),
      h('div', { class: 'fn-name t-body-sm' }),
      h('div', { class: 'fn-pill t-body-sm' }, h('span')),
      h('span', { class: 'fn-flag' }));
    return el;
  }

  function paintNode(el, c) {
    el.setAttribute('aria-label', `${c.code} ${c.name}`);
    $('.fn-code', el).textContent = c.code;
    $('.fn-name', el).textContent = shortName(c.name);
    $('.fn-pill span', el).textContent = `${c.name} · ${ageText(c.dob)}`;
    const frame = $('.photo-frame', el);
    const key = c.photo || '';
    if (frame.dataset.photo !== key) {
      frame.dataset.photo = key;
      frame.replaceChildren(c.photo
        ? h('img', { src: c.photo, alt: `Retrato 3x4 de ${c.name}`, draggable: 'false' })
        : h('div', { class: 'photo-ph' }, icon('person')));
    }
    el.style.left = `${c.x - NODE_W / 2}px`;
    el.style.top = `${c.y - NODE_H / 2}px`;
    const days = daysToBirthday(c.dob);
    const hot = days !== null && days <= BIRTHDAY_WINDOW;
    el.dataset.hot = hot ? '1' : '0';
    $('.fn-flag', el).textContent = days === 0 ? 'HOJE' : `D-${pad(days ?? 0)}`;
  }

  function buildCircle(s) {
    const el = h('div', { class: 'sector-circle', 'data-id': s.id },
      h('div', { class: 'sc-label' },
        h('span', { class: 't-label-sm mute up tn sc-text' }),
        h('button', { type: 'button', class: 'sc-edit', 'aria-label': 'Editar círculo', 'data-act': 'edit' }, icon('edit', 14))),
      h('span', { class: 'sc-deg n', text: '000°' }),
      h('span', { class: 'sc-deg e', text: '090°' }),
      h('span', { class: 'sc-deg s', text: '180°' }),
      h('span', { class: 'sc-deg w', text: '270°' }),
      ...['n', 's', 'w', 'e'].map((d) => h('span', { class: `sc-handle ${d}`, 'data-handle': d })));
    return el;
  }

  function paintCircle(el, s) {
    el.style.left = `${s.x - s.r}px`;
    el.style.top = `${s.y - s.r}px`;
    el.style.width = `${s.r * 2}px`;
    el.style.height = `${s.r * 2}px`;
    $('.sc-text', el).textContent = `SETOR // ${s.name} · ${pad(store.membersOf(s.id).length)} PASTAS`;
  }

  function render() {
    const { contacts, sectors, connections } = store.state;

    const aliveNodes = new Set(contacts.map((c) => c.id));
    for (const [id, el] of nodeEls) if (!aliveNodes.has(id)) { el.remove(); nodeEls.delete(id); }
    contacts.forEach((c) => {
      let el = nodeEls.get(c.id);
      if (!el) { el = buildNode(c); nodeEls.set(c.id, el); layerNodes.append(el); }
      paintNode(el, c);
    });

    const aliveCircles = new Set(sectors.map((s) => s.id));
    for (const [id, el] of circleEls) if (!aliveCircles.has(id)) { el.remove(); circleEls.delete(id); }
    sectors.forEach((s) => {
      let el = circleEls.get(s.id);
      if (!el) { el = buildCircle(s); circleEls.set(s.id, el); layerCircles.append(el); }
      paintCircle(el, s);
    });

    const aliveLinks = new Set(connections.map((k) => k.id));
    for (const [id, el] of linkEls) if (!aliveLinks.has(id)) { el.remove(); linkEls.delete(id); }
    for (const [id, el] of labelEls) if (!aliveLinks.has(id)) { el.remove(); labelEls.delete(id); }
    connections.forEach((k) => {
      if (!linkEls.has(k.id)) { const p = svgEl('path', { class: 'link' }); linkEls.set(k.id, p); layerLinks.append(p); }
      if (!labelEls.has(k.id)) { const l = h('div', { class: 'link-label t-label-sm' }); labelEls.set(k.id, l); layerLabels.append(l); }
      labelEls.get(k.id).textContent = k.label || '';
      labelEls.get(k.id).hidden = !k.label;
    });

    layoutLinks();
    applyStates();
    $('#tm-index').textContent = `INDEX: ${pad(contacts.length)} PASTAS`;
    $('#tm-sectors').textContent = `SETORES: ${pad(sectors.length)}`;
  }

  function layoutLinks() {
    for (const k of store.state.connections) {
      const a = store.contact(k.a);
      const b = store.contact(k.b);
      const path = linkEls.get(k.id);
      const label = labelEls.get(k.id);
      if (!a || !b || !path) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const sign = k.id.charCodeAt(0) % 2 ? 1 : -1;
      const off = Math.min(80, len * 0.18) * sign;
      const cx = (a.x + b.x) / 2 + (-dy / len) * off;
      const cy = (a.y + b.y) / 2 + (dx / len) * off;
      path.setAttribute('d', `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`);
      label.style.left = `${0.25 * a.x + 0.5 * cx + 0.25 * b.x}px`;
      label.style.top = `${0.25 * a.y + 0.5 * cy + 0.25 * b.y}px`;
    }
  }

  function chainOf(rootId) {
    const seen = new Set([rootId]);
    const stack = [rootId];
    while (stack.length) {
      const id = stack.pop();
      for (const k of store.linksOf(id)) {
        const other = k.a === id ? k.b : k.a;
        if (!seen.has(other)) { seen.add(other); stack.push(other); }
      }
    }
    return seen;
  }

  function applyStates() {
    const sel = store.selectedId;
    const chain = tools.isolate && sel ? chainOf(sel) : null;
    for (const [id, el] of nodeEls) {
      const dimBySearch = search.matches && !search.matches.has(id);
      const dimByChain = chain && !chain.has(id);
      el.classList.toggle('is-selected', id === sel);
      el.classList.toggle('is-match', !!(search.matches && search.matches.has(id)));
      el.classList.toggle('is-dim', !!(dimBySearch || dimByChain));
      el.classList.toggle('is-hot', tools.birthdays && el.dataset.hot === '1');
    }
    for (const k of store.state.connections) {
      const path = linkEls.get(k.id);
      const label = labelEls.get(k.id);
      if (!path) continue;
      const touchesSel = sel && (k.a === sel || k.b === sel);
      const inChain = chain && chain.has(k.a) && chain.has(k.b);
      const dimBySearch = search.matches && !(search.matches.has(k.a) && search.matches.has(k.b));
      const dim = !!((chain && !inChain) || dimBySearch);
      path.classList.toggle('is-chain', !!inChain);
      path.classList.toggle('is-focus', !!touchesSel && !inChain);
      path.classList.toggle('link-flow', !!(touchesSel || inChain));
      path.classList.toggle('is-dim', dim);
      label.classList.toggle('is-dim', dim);
    }
    for (const [id, el] of circleEls) el.classList.toggle('is-active', id === activeCircleId);
    $$('.hud-key[data-tool="birthdays"]').forEach((b) => { b.classList.toggle('on', tools.birthdays); b.setAttribute('aria-pressed', String(tools.birthdays)); });
    $$('.hud-key[data-tool="isolate"]').forEach((b) => { b.classList.toggle('on', tools.isolate); b.setAttribute('aria-pressed', String(tools.isolate)); });
  }

  function setNodePosition(id, x, y) {
    const c = store.contact(id);
    if (!c) return;
    c.x = x; c.y = y;
    const el = nodeEls.get(id);
    el.style.left = `${x - NODE_W / 2}px`;
    el.style.top = `${y - NODE_H / 2}px`;
  }

  function refreshCircleCounts() {
    store.state.sectors.forEach((s) => paintCircle(circleEls.get(s.id), s));
  }

  /* pointer interaction: pan, node drag, circle drag, circle resize */
  let gesture = null;

  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const nodeEl = e.target.closest('.folder-node');
    const circleEl = e.target.closest('.sector-circle');
    const handle = e.target.closest('.sc-handle');
    const edit = e.target.closest('[data-act="edit"]');
    viewport.setPointerCapture(e.pointerId);
    const start = { cx: e.clientX, cy: e.clientY };

    if (edit && circleEl) {
      gesture = { type: 'none' };
      openCircleModal(circleEl.dataset.id);
      return;
    }
    if (handle && circleEl) {
      gesture = { type: 'resize', id: circleEl.dataset.id };
      activeCircleId = gesture.id;
      return;
    }
    if (nodeEl) {
      const c = store.contact(nodeEl.dataset.id);
      const w = worldPoint(e.clientX, e.clientY);
      gesture = { type: 'node', id: c.id, el: nodeEl, offX: c.x - w.x, offY: c.y - w.y, start, moved: false };
      return;
    }
    if (circleEl) {
      const s = store.sector(circleEl.dataset.id);
      const w = worldPoint(e.clientX, e.clientY);
      const members = store.membersOf(s.id).map((m) => ({ id: m.id, dx: m.x - s.x, dy: m.y - s.y }));
      gesture = { type: 'circle', id: s.id, offX: s.x - w.x, offY: s.y - w.y, members, start, moved: false };
      activeCircleId = s.id;
      return;
    }
    userMoved = true;
    gesture = { type: 'pan', start, camX: cam.x, camY: cam.y };
    viewport.classList.add('panning');
  });

  viewport.addEventListener('pointermove', (e) => {
    const r = viewport.getBoundingClientRect();
    pointer.x = e.clientX - r.left;
    pointer.y = e.clientY - r.top;
    lastMove = performance.now();
    if (!gesture) return;
    const moved = Math.hypot(e.clientX - (gesture.start?.cx ?? e.clientX), e.clientY - (gesture.start?.cy ?? e.clientY)) > 4;

    if (gesture.type === 'pan') {
      cam.x = gesture.camX + (e.clientX - gesture.start.cx);
      cam.y = gesture.camY + (e.clientY - gesture.start.cy);
      applyCamera();
    } else if (gesture.type === 'node') {
      if (!gesture.moved && !moved) return;
      gesture.moved = true;
      gesture.el.classList.add('dragging');
      const w = worldPoint(e.clientX, e.clientY);
      setNodePosition(gesture.id, w.x + gesture.offX, w.y + gesture.offY);
      layoutLinks();
    } else if (gesture.type === 'circle') {
      if (!gesture.moved && !moved) return;
      gesture.moved = true;
      const s = store.sector(gesture.id);
      const w = worldPoint(e.clientX, e.clientY);
      s.x = w.x + gesture.offX;
      s.y = w.y + gesture.offY;
      paintCircle(circleEls.get(s.id), s);
      gesture.members.forEach((m) => setNodePosition(m.id, s.x + m.dx, s.y + m.dy));
      layoutLinks();
    } else if (gesture.type === 'resize') {
      const s = store.sector(gesture.id);
      const w = worldPoint(e.clientX, e.clientY);
      s.r = Math.round(Math.min(900, Math.max(80, Math.hypot(w.x - s.x, w.y - s.y))));
      paintCircle(circleEls.get(s.id), s);
    }
  });

  const endGesture = (e) => {
    if (!gesture) return;
    const g = gesture;
    gesture = null;
    viewport.classList.remove('panning');
    if (viewport.hasPointerCapture(e.pointerId)) viewport.releasePointerCapture(e.pointerId);
    if (g.type === 'node') {
      g.el.classList.remove('dragging');
      if (g.moved) {
        const c = store.contact(g.id);
        store.moveContacts([{ id: c.id, x: c.x, y: c.y }]);
        reassignSector(c);
      } else {
        store.select(g.id);
      }
    } else if (g.type === 'circle' && g.moved) {
      const s = store.sector(g.id);
      store.moveSector(s.id, { x: Math.round(s.x), y: Math.round(s.y) }, g.members.map((m) => ({ id: m.id, x: s.x + m.dx, y: s.y + m.dy })));
    } else if (g.type === 'resize') {
      const s = store.sector(g.id);
      store.moveSector(s.id, { r: s.r });
    }
  };
  viewport.addEventListener('pointerup', endGesture);
  viewport.addEventListener('pointercancel', endGesture);

  function reassignSector(c) {
    const inside = store.state.sectors
      .filter((s) => Math.hypot(c.x - s.x, c.y - s.y) <= s.r)
      .sort((a, b) => a.r - b.r)[0];
    const next = inside ? inside.id : null;
    if (next !== c.sectorId) {
      store.updateContact(c.id, { sectorId: next });
      setStatus(inside ? `${c.code} MOVIDA PARA SETOR // ${inside.name}` : `${c.code} FORA DE QUALQUER SETOR`, 'info');
    }
  }

  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    userMoved = true;
    const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
    zoomAt(e.clientX, e.clientY, factor);
  }, { passive: false });

  viewport.addEventListener('dblclick', (e) => {
    if (e.target.closest('.folder-node, .sector-circle')) return;
    zoomAt(e.clientX, e.clientY, 1.35);
  });

  layerNodes.addEventListener('keydown', (e) => {
    const el = e.target.closest('.folder-node');
    if (!el) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); store.select(el.dataset.id); }
  });

  /* circles toggle and modal */
  function setCircles(on) {
    circlesOn = on;
    circlesBtn.setAttribute('aria-checked', String(on));
    layerCircles.classList.toggle('off', !on);
    $('#circles-label').textContent = on ? 'CÍRCULOS [ON]' : 'CÍRCULOS [OFF]';
    $('#circles-dot').className = on ? 'dot' : 'dot mute-bg';
  }
  circlesBtn.addEventListener('click', () => setCircles(!circlesOn));

  function openCircleModal(id = null) {
    const existing = id ? store.sector(id) : null;
    const center = worldPoint(viewport.getBoundingClientRect().left + viewSize().w / 2, viewport.getBoundingClientRect().top + viewSize().h / 2);
    const name = h('input', { class: 'field sm up', type: 'text', maxlength: '40', placeholder: 'FACULDADE', value: existing?.name || '' });
    const x = h('input', { class: 'field sm mono', type: 'number', value: Math.round(existing?.x ?? center.x) });
    const y = h('input', { class: 'field sm mono', type: 'number', value: Math.round(existing?.y ?? center.y) });
    const r = h('input', { class: 'field sm mono', type: 'number', min: '80', max: '900', value: Math.round(existing?.r ?? 200) });
    const err = h('span', { class: 't-label-sm err' });
    const checks = store.state.contacts.map((c) => {
      const cb = h('input', { type: 'checkbox', value: c.id });
      cb.checked = existing ? c.sectorId === existing.id : false;
      return h('label', {}, cb, h('span', { class: 't-label-sm tn mute', text: c.code }), h('span', { class: 't-body-sm', text: c.name }));
    });
    const members = h('div', { class: 'member-list' }, checks.length ? checks : h('div', { class: 'empty t-label-sm', text: 'NENHUMA PASTA ARQUIVADA' }));

    const save = (close) => {
      const nm = name.value.trim().toUpperCase();
      const rv = Math.round(+r.value);
      if (!nm) { err.textContent = 'INFORME O NOME DO SETOR'; return; }
      if (!(rv >= 80 && rv <= 900)) { err.textContent = 'RAIO ENTRE 80 E 900'; return; }
      const ids = $$('input:checked', members).map((i) => i.value);
      const data = { name: nm, x: Math.round(+x.value || 0), y: Math.round(+y.value || 0), r: rv };
      if (existing) store.updateSector(existing.id, data, ids);
      else store.addSector(data, ids);
      setStatus(`SETOR // ${nm} ${existing ? 'ATUALIZADO' : 'CRIADO'}`, 'ok');
      close();
    };

    openModal({
      title: existing ? 'EDITAR CÍRCULO' : '+ NOVO CÍRCULO',
      body: [
        fieldRow('NOME DO SETOR', name),
        h('div', { class: 'grid3' }, fieldRow('POSIÇÃO X', x), fieldRow('POSIÇÃO Y', y), fieldRow('RAIO', r)),
        fieldRow('PASTAS MEMBROS', members),
        err
      ],
      actions: [
        existing ? { label: 'EXCLUIR', danger: true, onClick: (close) => { store.removeSector(existing.id); setStatus('SETOR REMOVIDO', 'warn'); close(); } } : null,
        { spacer: true },
        { label: 'CANCELAR', onClick: (close) => close() },
        { label: existing ? 'SALVAR' : 'CRIAR CÍRCULO', primary: true, onClick: save }
      ].filter(Boolean)
    });
  }
  $('#new-circle-btn').addEventListener('click', () => openCircleModal());

  /* radar search */
  function matchContact(c, q) {
    const sector = store.sector(c.sectorId);
    const hay = [
      c.name, c.code, c.notes, sector?.name,
      ...c.occasions.map((o) => o.title),
      ...c.boxes.flatMap((b) => [b.title, b.content])
    ].map(norm).join(' \n ');
    return q.split(/\s+/).every((term) => hay.includes(term));
  }

  function runSearch() {
    const q = norm(searchInput.value.trim());
    search.query = q;
    search.matches = q ? new Set(store.state.contacts.filter((c) => matchContact(c, q)).map((c) => c.id)) : null;
    const hits = $('#tm-hits');
    hits.hidden = !q;
    if (q) hits.textContent = `RESULTADOS: ${pad(search.matches.size)}`;
    applyStates();
  }
  searchInput.addEventListener('input', debounce(runSearch, 80));
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && search.matches && search.matches.size) {
      const first = [...search.matches][0];
      onOpenRegistration('radar');
      store.select(first);
      setTimeout(() => centerOn(first), 260);
    }
    if (e.key === 'Escape') { e.stopPropagation(); searchInput.value = ''; runSearch(); searchInput.blur(); }
  });

  /* instruments */
  function setCamo(on) {
    tools.camo = on;
    camo.hidden = !on;
    camo.setAttribute('aria-hidden', String(!on));
    document.title = on ? 'Documento' : originalTitle;
    if (on && document.activeElement) document.activeElement.blur();
  }

  function toggleBirthdays() {
    tools.birthdays = !tools.birthdays;
    applyStates();
    const n = nodeEls.size ? [...nodeEls.values()].filter((e) => e.dataset.hot === '1').length : 0;
    setStatus(tools.birthdays ? `RADAR ANIVERSÁRIOS ATIVO // ${pad(n)} PASTAS NOS PRÓXIMOS ${BIRTHDAY_WINDOW} DIAS` : 'RADAR ANIVERSÁRIOS DESATIVADO', 'info');
  }

  function toggleIsolate() {
    if (!tools.isolate && !store.selectedId) { setStatus('SELECIONE UMA PASTA PARA ISOLAR A TEIA', 'warn'); return; }
    tools.isolate = !tools.isolate;
    applyStates();
    setStatus(tools.isolate ? 'TEIA ISOLADA // CADEIA DE VÍNCULOS DA PASTA SELECIONADA' : 'TEIA RESTAURADA', 'info');
  }

  function treeLayout() {
    const contacts = store.state.contacts;
    if (!contacts.length) return;
    const adj = new Map(contacts.map((c) => [c.id, []]));
    store.state.connections.forEach((k) => {
      if (adj.has(k.a) && adj.has(k.b)) { adj.get(k.a).push(k.b); adj.get(k.b).push(k.a); }
    });
    const visited = new Set();
    const comps = [];
    const order = [...contacts].sort((a, b) => adj.get(b.id).length - adj.get(a.id).length || a.code.localeCompare(b.code));
    const sel = store.selectedId;
    const roots = sel ? [store.contact(sel), ...order] : order;
    for (const rootC of roots) {
      if (!rootC || visited.has(rootC.id)) continue;
      const tree = { id: rootC.id, kids: [] };
      visited.add(rootC.id);
      const queue = [tree];
      while (queue.length) {
        const node = queue.shift();
        for (const nb of adj.get(node.id)) {
          if (visited.has(nb)) continue;
          visited.add(nb);
          const child = { id: nb, kids: [] };
          node.kids.push(child);
          queue.push(child);
        }
      }
      comps.push(tree);
    }
    const H_GAP = 150;
    const V_GAP = 190;
    const targets = new Map();
    let cursor = 0;
    const place = (node, depth) => {
      if (!node.kids.length) {
        const x = cursor;
        cursor += H_GAP;
        targets.set(node.id, { x, y: depth * V_GAP });
        return x;
      }
      const xs = node.kids.map((k) => place(k, depth + 1));
      const x = (xs[0] + xs[xs.length - 1]) / 2;
      targets.set(node.id, { x, y: depth * V_GAP });
      return x;
    };
    comps.forEach((t) => { place(t, 0); cursor += H_GAP * 0.5; });

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    targets.forEach((p) => { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); });
    const cx = contacts.reduce((a, c) => a + c.x, 0) / contacts.length;
    const cy = contacts.reduce((a, c) => a + c.y, 0) / contacts.length;
    const shiftX = cx - (minX + maxX) / 2;
    const shiftY = cy - (minY + maxY) / 2;
    const moves = contacts.map((c) => ({ id: c.id, from: { x: c.x, y: c.y }, to: { x: targets.get(c.id).x + shiftX, y: targets.get(c.id).y + shiftY } }));

    cancelAnimationFrame(tweenRaf);
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / 620);
      const e = 1 - Math.pow(1 - t, 3);
      moves.forEach((m) => setNodePosition(m.id, m.from.x + (m.to.x - m.from.x) * e, m.from.y + (m.to.y - m.from.y) * e));
      layoutLinks();
      if (t < 1) tweenRaf = requestAnimationFrame(step);
      else {
        store.moveContacts(moves.map((m) => ({ id: m.id, x: m.to.x, y: m.to.y })));
        fit();
        setStatus(`ÁRVORE ALINHADA // ${pad(comps.length)} CADEIAS`, 'ok');
      }
    };
    tweenRaf = requestAnimationFrame(step);
  }

  function downloadBackup() {
    const blob = new Blob([JSON.stringify(store.exportData(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `archive-05-backup-${new Date().toISOString().slice(0, 10)}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setStatus('BACKUP JSON EXPORTADO', 'ok');
  }

  const getSlot = () => localStorage.getItem(SLOT_KEY);
  function paintSlot() {
    const act = SLOT_ACTIONS[getSlot()];
    $('#slot-icon').textContent = act ? act.icon : 'add';
    $('#slot-tip').textContent = act ? `${act.label} · SHIFT+CLIQUE CONFIGURA` : 'SLOT LIVRE · CLIQUE PARA CONFIGURAR';
    $('.hud-key[data-tool="slot"]').classList.toggle('cfg', !!act);
  }

  function runSlot() {
    const act = getSlot();
    if (!SLOT_ACTIONS[act]) { openSlotModal(); return; }
    if (act === 'center') { store.selectedId ? centerOn(store.selectedId) : fit(); }
    else if (act === 'export') downloadBackup();
    else if (act === 'circles') setCircles(!circlesOn);
    else if (act === 'reset') { cam.k = 1; fit(); cam.k = 1; applyCamera(); }
    else if (act === 'register') onOpenRegistration('add');
    else if (act === 'lock') onLock();
  }

  function openSlotModal() {
    let chosen = getSlot() || 'center';
    const list = h('div', { class: 'radio-list' }, Object.entries(SLOT_ACTIONS).map(([key, a]) => {
      const rb = h('input', { type: 'radio', name: 'slot', value: key });
      rb.checked = key === chosen;
      rb.addEventListener('change', () => { chosen = key; });
      return h('label', {}, rb, icon(a.icon, 16), h('span', { class: 't-label-sm up', text: a.label }));
    }));
    openModal({
      title: '[05] SLOT LIVRE',
      body: [h('p', { class: 't-body-sm mute', text: 'Defina o comando executado pela tecla 5. Shift+clique no botão reabre esta configuração.' }), list],
      actions: [
        getSlot() ? { label: 'LIMPAR', danger: true, onClick: (close) => { localStorage.removeItem(SLOT_KEY); paintSlot(); close(); } } : null,
        { spacer: true },
        { label: 'CANCELAR', onClick: (close) => close() },
        { label: 'SALVAR', primary: true, onClick: (close) => { localStorage.setItem(SLOT_KEY, chosen); paintSlot(); setStatus(`SLOT [05] // ${SLOT_ACTIONS[chosen].label}`, 'ok'); close(); } }
      ].filter(Boolean)
    });
  }

  function runTool(tool, e) {
    if (tool === 'camo') setCamo(true);
    else if (tool === 'birthdays') toggleBirthdays();
    else if (tool === 'tree') treeLayout();
    else if (tool === 'isolate') toggleIsolate();
    else if (tool === 'slot') { if (e && e.shiftKey) openSlotModal(); else runSlot(); }
  }

  hud.addEventListener('click', (e) => {
    const key = e.target.closest('.hud-key');
    if (key) runTool(key.dataset.tool, e);
  });
  paintSlot();

  /* hud dwell timer */
  const fmt = (ms) => `${pad(Math.floor(ms / 1000))}.${Math.floor((ms % 1000) / 100)}s`;

  function setHud(on) {
    hudVisible = on;
    hudWrap.classList.toggle('revealed', on);
    if (on) revealedAt = performance.now();
  }

  hudPin.addEventListener('click', () => {
    pinned = !pinned;
    hudPin.setAttribute('aria-pressed', String(pinned));
    hudPin.textContent = pinned ? 'FIXO' : 'FIXAR';
    hudPin.title = pinned ? 'Desafixar painel' : 'Fixar painel';
  });

  hudWrap.addEventListener('pointermove', () => { lastMove = performance.now(); });

  setInterval(() => {
    if (!$('#pane-radar').classList.contains('is-active') || tools.camo) return;
    const idle = performance.now() - lastMove;
    if (!hudVisible) {
      hudGhost.textContent = fmt(Math.max(0, 5000 - idle));
      if (idle >= 5000) setHud(true);
      return;
    }
    if (pinned) return;
    const r = hud.getBoundingClientRect();
    const v = viewport.getBoundingClientRect();
    const px = pointer.x + v.left;
    const py = pointer.y + v.top;
    const dist = Math.hypot(Math.max(r.left - px, 0, px - r.right), Math.max(r.top - py, 0, py - r.bottom));
    if (dist > 160 && lastMove > revealedAt + 150) { setHud(false); lastMove = performance.now(); }
  }, 100);

  /* keyboard */
  document.addEventListener('keydown', (e) => {
    if (isModalOpen()) return;
    const appActive = $('#view-app').classList.contains('is-active');
    if (!appActive) return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (tools.camo) return;
      onOpenRegistration('radar');
      searchInput.focus();
      searchInput.select();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setCamo(!tools.camo);
      return;
    }
    if (tools.camo) {
      if (e.key === '1') { e.preventDefault(); setCamo(false); }
      return;
    }
    if (typingTarget(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const map = { 1: 'camo', 2: 'birthdays', 3: 'tree', 4: 'isolate', 5: 'slot' };
    if (map[e.key]) {
      e.preventDefault();
      if (map[e.key] !== 'camo' && !$('#pane-radar').classList.contains('is-active')) return;
      runTool(map[e.key], e);
    }
  });

  camo.addEventListener('dblclick', () => setCamo(false));

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  $('#kbd-hint').textContent = isMac ? '⌘K' : 'Ctrl K';

  store.on('change', () => { render(); if (search.query) runSearch(); });
  store.on('select', () => applyStates());
  new ResizeObserver(() => { if (fitted && !userMoved && tools.camo === false) fit(); }).observe(viewport);

  return {
    onShow() {
      if (!fitted) { fit(); fitted = true; }
      lastMove = performance.now();
    },
    reset() {
      fitted = false;
      userMoved = false;
      tools.birthdays = false;
      tools.isolate = false;
      searchInput.value = '';
      search.query = '';
      search.matches = null;
      setCamo(false);
      setHud(false);
    },
    centerOn,
    fit
  };
}
