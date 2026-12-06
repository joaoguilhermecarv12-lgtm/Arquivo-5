import { store } from './store.js';
import { $, h, icon, pad, uid, ageText, ageOf, parseBR, formatBR, maskDate, setStatus } from './util.js';

const FORMATS = [['texto', 'Texto'], ['lista', 'Lista'], ['etiqueta', 'Etiqueta']];
const PORTRAIT_W = 360;
const PORTRAIT_H = 480;
const MAX_FILE_BYTES = 12 * 1024 * 1024;

async function cropToPortrait(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('IMAGEM ILEGÍVEL'));
      i.src = url;
    });
    const target = PORTRAIT_W / PORTRAIT_H;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    let sw, sh;
    if (iw / ih > target) { sh = ih; sw = ih * target; } else { sw = iw; sh = iw / target; }
    const sx = (iw - sw) / 2;
    const sy = (ih - sh) * 0.3;
    const canvas = document.createElement('canvas');
    canvas.width = PORTRAIT_W;
    canvas.height = PORTRAIT_H;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, PORTRAIT_W, PORTRAIT_H);
    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function initRegistration({ onDone }) {
  const form = $('#register-form');
  const nameInput = $('#input-fullname');
  const dobInput = $('#input-dob');
  const ageChip = $('#age-chip');
  const sectorSel = $('#input-sector');
  const notesInput = $('#input-notes');
  const connList = $('#conn-list');
  const occTitle = $('#occ-title');
  const occDate = $('#occ-date');
  const occList = $('#occ-list');
  const boxList = $('#custom-builder-list');
  const errEl = $('#form-error');
  const submitBtn = $('#submit-btn');
  const submitLabel = $('#submit-label');
  const photoInput = $('#photo-input');

  const st = { photo: null, conns: [], occasions: [], boxes: [] };

  maskDate(dobInput);
  maskDate(occDate);

  function paintPhoto() {
    const has = !!st.photo;
    $('#vf-img').hidden = !has;
    $('#vf-empty').hidden = has;
    $('#sim-img').hidden = !has;
    $('#sim-ph').hidden = has;
    if (has) { $('#vf-img').src = st.photo; $('#sim-img').src = st.photo; }
  }

  function paintCode() {
    const code = store.nextCode();
    $('#form-title').textContent = `FICHA DE CATALOGAÇÃO // #${code}`;
    $('#sim-code').textContent = code;
    $('#sim-code-front').textContent = code;
  }

  function paintPreview() {
    const name = nameInput.value.trim() || 'Novo Contato';
    const dob = parseBR(dobInput.value);
    const age = ageOf(dob);
    ageChip.textContent = age === null ? '--' : `${age} anos`;
    $('#preview-pill-text').textContent = age === null ? name : `${name} · ${ageText(dob)}`;
  }

  function paintSectors() {
    const keep = sectorSel.value;
    sectorSel.replaceChildren(
      h('option', { value: '', text: 'SEM SETOR' }),
      ...store.state.sectors.map((s) => h('option', { value: s.id, text: `SETOR // ${s.name}` })));
    sectorSel.value = store.state.sectors.some((s) => s.id === keep) ? keep : '';
  }

  function paintConns() {
    connList.replaceChildren(...st.conns.map((row, i) => {
      const used = new Set(st.conns.filter((_, j) => j !== i).map((r) => r.id));
      const sel = h('select', { class: 'field sm mono', 'aria-label': 'Pasta conectada' },
        h('option', { value: '', text: 'SELECIONAR PASTA' }),
        store.state.contacts.filter((c) => !used.has(c.id)).map((c) => h('option', { value: c.id, text: `${c.code} · ${c.name}` })));
      sel.value = row.id;
      const label = h('input', { class: 'field sm', type: 'text', maxlength: '30', placeholder: 'Tipo de vínculo', value: row.label, 'aria-label': 'Tipo de vínculo' });
      sel.addEventListener('change', () => { row.id = sel.value; });
      label.addEventListener('input', () => { row.label = label.value; });
      return h('div', { class: 'conn-row' }, sel, label,
        h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Remover vínculo', onclick: () => { st.conns.splice(i, 1); paintConns(); } }, icon('close', 14)));
    }));
  }

  function paintOcc() {
    const sorted = [...st.occasions].sort((a, b) => a.date.localeCompare(b.date));
    occList.replaceChildren(...sorted.map((o) =>
      h('div', { class: 'occ-item t-body-sm' },
        h('span', { text: o.title }),
        h('span', { class: 'row-flex' },
          h('span', { class: 't-label-sm mute tn', text: formatBR(o.date) }),
          h('button', { type: 'button', class: 'tiny-x', 'aria-label': 'Remover ocasião', onclick: () => { st.occasions = st.occasions.filter((x) => x.id !== o.id); paintOcc(); } }, icon('close', 14))))));
  }

  function paintBoxes() {
    boxList.replaceChildren(...st.boxes.map((b, i) => {
      const title = h('input', { class: 'field sm mono up', type: 'text', maxlength: '40', placeholder: 'TÍTULO DA CAIXA', value: b.title, 'aria-label': 'Título da caixa', style: { flex: '1' } });
      const format = h('select', { class: 'field sm mono', 'aria-label': 'Formato da caixa' }, FORMATS.map(([v, l]) => h('option', { value: v, text: l })));
      format.value = b.format;
      const content = h('input', { class: 'field sm mono', type: 'text', maxlength: '500', placeholder: 'CONTEÚDO DA INFORMAÇÃO', value: b.content, 'aria-label': 'Conteúdo da informação' });
      title.addEventListener('input', () => { b.title = title.value; });
      format.addEventListener('change', () => {
        b.format = format.value;
        content.placeholder = b.format === 'lista' ? 'ITENS SEPARADOS POR ;' : b.format === 'etiqueta' ? 'ETIQUETAS SEPARADAS POR VÍRGULA' : 'CONTEÚDO DA INFORMAÇÃO';
      });
      content.addEventListener('input', () => { b.content = content.value; });
      return h('div', { class: 'builder-item' },
        h('div', { class: 'top' },
          h('div', { class: 'ttl' }, h('span', { class: 't-label-sm amber tn', text: `${pad(7 + i)} //` }), title),
          h('div', { class: 'ctl-r' }, format,
            h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Remover caixa', onclick: () => { st.boxes.splice(i, 1); paintBoxes(); } }, icon('close', 14)))),
        content);
    }));
  }

  function resetState() {
    st.photo = null;
    st.conns = [{ id: '', label: '' }];
    st.occasions = [];
    st.boxes = [];
    errEl.textContent = '';
    paintPhoto(); paintConns(); paintOcc(); paintBoxes(); paintPreview(); paintCode(); paintSectors();
  }

  function findSlot(cx, cy, radius) {
    const others = store.state.contacts;
    let best = { x: cx, y: cy, score: -1 };
    for (let i = 0; i < 48; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = radius * Math.sqrt(Math.random());
      const x = cx + Math.cos(ang) * rad;
      const y = cy + Math.sin(ang) * rad;
      const score = others.length ? Math.min(...others.map((o) => Math.hypot(o.x - x, o.y - y))) : 999;
      if (score > best.score) best = { x, y, score };
    }
    return best;
  }

  nameInput.addEventListener('input', paintPreview);
  dobInput.addEventListener('input', paintPreview);

  $('#photo-btn').addEventListener('click', () => photoInput.click());
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files[0];
    photoInput.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { errEl.textContent = 'FORMATO NÃO SUPORTADO // USE JPG, PNG OU WEBP'; return; }
    if (file.size > MAX_FILE_BYTES) { errEl.textContent = 'ARQUIVO ACIMA DE 12 MB'; return; }
    try {
      st.photo = await cropToPortrait(file);
      errEl.textContent = '';
      paintPhoto();
      setStatus('RETRATO RECORTADO NA PROPORÇÃO 3:4', 'ok');
    } catch (err) {
      errEl.textContent = err.message || 'FALHA AO PROCESSAR O RETRATO';
    }
  });

  $('#add-conn-btn').addEventListener('click', () => { st.conns.push({ id: '', label: '' }); paintConns(); });
  $('#add-custom-box-btn').addEventListener('click', () => {
    st.boxes.push({ id: uid(), title: '', content: '', format: 'texto' });
    paintBoxes();
    const inputs = boxList.querySelectorAll('input[type="text"]');
    const idx = (st.boxes.length - 1) * 2;
    if (inputs[idx]) inputs[idx].focus();
  });

  function addOccasion() {
    const title = occTitle.value.trim();
    const date = parseBR(occDate.value);
    if (!title) { errEl.textContent = 'INFORME O TÍTULO DA OCASIÃO'; occTitle.focus(); return; }
    if (!date) { errEl.textContent = 'DATA DA OCASIÃO INVÁLIDA // USE DD/MM/AAAA'; occDate.focus(); return; }
    st.occasions.push({ id: uid(), title, date });
    occTitle.value = '';
    occDate.value = '';
    errEl.textContent = '';
    paintOcc();
  }
  $('#occ-add-btn').addEventListener('click', addOccasion);
  [occTitle, occDate].forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addOccasion(); } }));

  form.addEventListener('reset', () => setTimeout(resetState, 0));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    const dob = parseBR(dobInput.value);
    if (!name) { errEl.textContent = 'NOME COMPLETO OBRIGATÓRIO'; nameInput.focus(); return; }
    if (!dob) { errEl.textContent = 'DATA DE NASCIMENTO INVÁLIDA // USE DD/MM/AAAA'; dobInput.focus(); return; }
    if (ageOf(dob) === null) { errEl.textContent = 'DATA DE NASCIMENTO NO FUTURO'; dobInput.focus(); return; }
    errEl.textContent = '';

    const sector = store.sector(sectorSel.value);
    const contacts = store.state.contacts;
    const cx = sector ? sector.x : contacts.length ? contacts.reduce((a, c) => a + c.x, 0) / contacts.length : 0;
    const cy = sector ? sector.y : contacts.length ? contacts.reduce((a, c) => a + c.y, 0) / contacts.length : 0;
    const slot = findSlot(cx, cy, sector ? sector.r * 0.6 : 320);

    const boxes = st.boxes
      .filter((b) => b.title.trim() || b.content.trim())
      .map((b) => ({
        id: b.id,
        title: b.title.trim().toUpperCase() || 'SEM TÍTULO',
        format: b.format,
        content: b.format === 'lista' ? b.content.split(';').map((s) => s.trim()).filter(Boolean).join('\n') : b.content.trim()
      }));

    const c = store.addContact({
      name, dob, sectorId: sector ? sector.id : null, notes: notesInput.value.trim(),
      photo: st.photo, x: Math.round(slot.x), y: Math.round(slot.y), boxes, occasions: st.occasions
    }, st.conns.filter((r) => r.id));

    submitLabel.textContent = `ARQUIVADO (#${c.code})`;
    submitBtn.disabled = true;
    setStatus(`${c.code} // ${name.toUpperCase()} ARQUIVADO NO MAPA`, 'ok');
    setTimeout(() => {
      submitLabel.textContent = 'ARQUIVAR NO MAPA';
      submitBtn.disabled = false;
      form.reset();
      onDone(c);
    }, 650);
  });

  store.on('change', () => {
    paintCode();
    paintSectors();
    paintConns();
  });

  resetState();

  return {
    onShow() { paintCode(); paintSectors(); paintConns(); },
    reset() { form.reset(); }
  };
}
