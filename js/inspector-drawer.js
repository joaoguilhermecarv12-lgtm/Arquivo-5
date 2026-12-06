import { store } from './store.js';
import { $, h, icon, pad, uid, ageText, ageOf, birthdayText, daysToBirthday, formatBR, parseBR, maskDate, setStatus, openModal, fieldRow } from './util.js';

const FORMATS = [['texto', 'Texto'], ['lista', 'Lista'], ['etiqueta', 'Etiqueta']];

export function initInspector() {
  const root = $('#inspector');
  const body = $('#insp-body');
  const codeEl = $('#dossier-code');
  const editBtn = $('#insp-edit');
  const cancelBtn = $('#insp-cancel');
  const closeBtn = $('#insp-close');
  const addBoxBtn = $('#add-info-box-btn');

  let editing = false;
  let draft = null;
  let occForm = null;
  let linkForm = null;
  let boxEdit = null;
  let currentId = null;

  const resetUi = () => { editing = false; draft = null; occForm = null; linkForm = null; boxEdit = null; };

  function photoNode(c) {
    return c.photo
      ? h('img', { src: c.photo, alt: `Retrato 3x4 de ${c.name}`, draggable: 'false' })
      : h('div', { class: 'photo-ph' }, icon('person'));
  }

  function identity(c) {
    const sector = store.sector(editing ? draft.sectorId : c.sectorId);
    const grid = h('div', { class: 'insp-grid' });

    const nameBlock = h('div', { class: 'span2' }, h('span', { class: 'k t-label-sm mute up', text: 'NOME' }));
    const ageVal = h('span', { class: 't-label-md tn', text: editing ? ageText(parseBR(draft.dob)) : ageText(c.dob) });
    if (editing) {
      const name = h('input', { class: 'field sm', type: 'text', maxlength: '80', value: draft.name, 'aria-label': 'Nome completo' });
      name.addEventListener('input', () => { draft.name = name.value; });
      nameBlock.append(name);
    } else {
      nameBlock.append(h('h2', { class: 't-title-md', text: c.name }));
    }
    grid.append(nameBlock);
    grid.append(h('div', {}, h('span', { class: 'k t-label-sm mute up', text: 'IDADE' }), ageVal));

    const sectorBlock = h('div', {}, h('span', { class: 'k t-label-sm mute up', text: 'SETOR' }));
    if (editing) {
      const sel = h('select', { class: 'field sm mono', 'aria-label': 'Setor' },
        h('option', { value: '', text: 'SEM SETOR' }),
        store.state.sectors.map((s) => h('option', { value: s.id, text: s.name })));
      sel.value = draft.sectorId || '';
      sel.addEventListener('change', () => { draft.sectorId = sel.value || null; });
      sectorBlock.append(sel);
    } else {
      sectorBlock.append(h('span', { class: 't-label-md up', text: sector ? sector.name : 'SEM SETOR' }));
    }
    grid.append(sectorBlock);

    const bdayBlock = h('div', { class: 'span2' }, h('span', { class: 'k t-label-sm mute up', text: 'ANIVERSÁRIO' }));
    if (editing) {
      const dob = h('input', { class: 'field sm mono', type: 'text', inputmode: 'numeric', maxlength: '10', placeholder: 'DD/MM/AAAA', value: draft.dob, 'aria-label': 'Data de nascimento' });
      maskDate(dob);
      dob.addEventListener('input', () => { draft.dob = dob.value; ageVal.textContent = ageText(parseBR(dob.value)); });
      bdayBlock.append(dob);
    } else {
      const days = daysToBirthday(c.dob);
      const soon = days !== null && days <= 30;
      bdayBlock.append(h('span', { class: `t-label-md tn ${soon ? 'amber' : ''}`, style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
        soon ? h('span', { class: 'dot dot-sm amber-bg' }) : null, birthdayText(c.dob)));
    }
    grid.append(bdayBlock);

    return h('div', { class: 'insp-sec' }, h('div', { class: 'insp-id' }, h('div', { class: 'insp-photo' }, photoNode(c)), grid));
  }

  function occasions(c) {
    const list = [...c.occasions].sort((a, b) => a.date.localeCompare(b.date));
    const head = h('div', { class: 'sec-head' },
      h('span', { class: 't-label-sm mute up wide', text: 'REGISTRO DE OCASIÕES' }),
      h('span', { class: 'row-flex' },
        h('span', { class: 't-label-sm mute tn', text: pad(list.length) }),
        h('button', { type: 'button', class: 'tiny-e', 'aria-label': 'Adicionar ocasião', onclick: () => { occForm = occForm ? null : { title: '', date: '' }; render(); } }, icon('add', 16))));
    const rows = h('div', { class: 'timeline' }, list.length ? list.map((o) =>
      h('div', { class: 'tl-row' },
        h('span', { class: 't-body-sm', text: o.title }),
        h('span', { class: 'row-flex' },
          h('span', { class: 't-label-sm mute tn nowrap', text: formatBR(o.date) }),
          h('button', { type: 'button', class: 'tiny-x', 'aria-label': 'Excluir ocasião', onclick: () => {
            store.updateContact(c.id, { occasions: c.occasions.filter((x) => x.id !== o.id) });
            setStatus('OCASIÃO EXCLUÍDA', 'warn');
          } }, icon('close', 14))))) : h('span', { class: 't-body-sm mute', text: 'Nenhuma ocasião registrada.' }));
    const sec = h('div', { class: 'insp-sec' }, head, rows);
    if (occForm) {
      const t = h('input', { class: 'field sm', type: 'text', maxlength: '80', placeholder: 'Ocasião', value: occForm.title, 'aria-label': 'Ocasião' });
      const d = h('input', { class: 'field sm mono', type: 'text', inputmode: 'numeric', maxlength: '10', placeholder: 'DD/MM/AAAA', value: occForm.date, 'aria-label': 'Data' });
      maskDate(d);
      const err = h('span', { class: 't-label-sm err' });
      const submit = () => {
        const date = parseBR(d.value);
        if (!t.value.trim()) { err.textContent = 'INFORME A OCASIÃO'; return; }
        if (!date) { err.textContent = 'DATA INVÁLIDA'; return; }
        occForm = null;
        store.updateContact(c.id, { occasions: [...c.occasions, { id: uid(), title: t.value.trim(), date }] });
        setStatus('OCASIÃO REGISTRADA', 'ok');
      };
      t.addEventListener('input', () => { occForm.title = t.value; });
      d.addEventListener('input', () => { occForm.date = d.value; });
      [t, d].forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }));
      sec.append(h('div', { class: 'inline-add' }, t, d, h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Confirmar ocasião', onclick: submit }, icon('check', 16))), err);
      setTimeout(() => t.focus(), 0);
    }
    return sec;
  }

  function connections(c) {
    const sec = h('div', { class: 'insp-sec' }, h('span', { class: 't-label-sm mute up wide', text: 'ADENDOS & CONEXÕES' }));
    if (editing) {
      const ta = h('textarea', { class: 'field t-body-sm', rows: '4', maxlength: '2000', 'aria-label': 'Adendos' });
      ta.value = draft.notes;
      ta.addEventListener('input', () => { draft.notes = ta.value; });
      sec.append(ta);
    } else {
      sec.append(h('p', { class: `note-box t-body-sm${c.notes ? '' : ' mute'}`, text: c.notes || 'Sem adendos.' }));
    }
    const chips = h('div', { class: 'chips' });
    store.linksOf(c.id).forEach((k) => {
      const other = store.contact(k.a === c.id ? k.b : k.a);
      if (!other) return;
      const chip = h('span', { class: 'chip t-label-sm' },
        h('button', { type: 'button', class: 't-label-sm', text: `${other.name}${k.label ? ' · ' + k.label : ''}`, onclick: () => store.select(other.id) }));
      if (editing) chip.append(h('button', { type: 'button', class: 'tiny-x', 'aria-label': 'Remover vínculo', onclick: () => { store.removeConnection(k.id); setStatus('VÍNCULO REMOVIDO', 'warn'); } }, icon('close', 14)));
      chips.append(chip);
    });
    chips.append(h('button', { type: 'button', class: 'chip t-label-sm mute', onclick: () => { linkForm = linkForm ? null : { id: '', label: '' }; render(); } }, icon('add', 14), '\u00A0VÍNCULO'));
    sec.append(chips);

    if (linkForm) {
      const linked = new Set(store.linksOf(c.id).map((k) => (k.a === c.id ? k.b : k.a)));
      const options = store.state.contacts.filter((x) => x.id !== c.id && !linked.has(x.id));
      const sel = h('select', { class: 'field sm mono', 'aria-label': 'Pasta conectada' },
        h('option', { value: '', text: 'SELECIONAR PASTA' }),
        options.map((o) => h('option', { value: o.id, text: `${o.code} · ${o.name}` })));
      sel.value = linkForm.id;
      const label = h('input', { class: 'field sm', type: 'text', maxlength: '30', placeholder: 'Tipo de vínculo', value: linkForm.label, 'aria-label': 'Tipo de vínculo' });
      sel.addEventListener('change', () => { linkForm.id = sel.value; });
      label.addEventListener('input', () => { linkForm.label = label.value; });
      const submit = () => {
        if (!linkForm.id) return;
        store.addConnection(c.id, linkForm.id, linkForm.label.trim());
        linkForm = null;
        setStatus('VÍNCULO CRIADO', 'ok');
      };
      label.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      sec.append(h('div', { class: 'inline-add conn' }, sel, label, h('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Confirmar vínculo', onclick: submit }, icon('check', 16))));
    }
    return sec;
  }

  function boxContent(b) {
    const text = b.content || '';
    if (b.format === 'lista') {
      const items = text.split('\n').map((s) => s.trim()).filter(Boolean);
      return h('ul', { class: 't-body-sm', style: { margin: '0', paddingLeft: '16px' } }, items.map((i) => h('li', { text: i })));
    }
    if (b.format === 'etiqueta') {
      return h('div', { class: 'tags' }, text.split(',').map((s) => s.trim()).filter(Boolean).map((t) => h('span', { class: 'tag t-label-sm', text: t })));
    }
    return h('div', { class: 't-body-sm', text });
  }

  function boxEditor(c, index) {
    const e = boxEdit;
    const title = h('input', { class: 'field sm mono up', type: 'text', maxlength: '40', placeholder: 'TÍTULO DA CAIXA', value: e.title, 'aria-label': 'Título da caixa' });
    const format = h('select', { class: 'field sm mono', 'aria-label': 'Formato da caixa', style: { width: 'auto' } }, FORMATS.map(([v, l]) => h('option', { value: v, text: l })));
    format.value = e.format;
    const content = h('textarea', { class: 'field sm', rows: '3', maxlength: '1000', placeholder: 'CONTEÚDO DA INFORMAÇÃO', 'aria-label': 'Conteúdo da caixa' });
    content.value = e.content;
    title.addEventListener('input', () => { e.title = title.value; });
    format.addEventListener('change', () => { e.format = format.value; });
    content.addEventListener('input', () => { e.content = content.value; });
    const save = () => {
      const entry = { id: e.id, title: e.title.trim().toUpperCase() || 'SEM TÍTULO', content: e.content.trim(), format: e.format };
      const boxes = e.isNew ? [...c.boxes, entry] : c.boxes.map((b) => (b.id === e.id ? entry : b));
      boxEdit = null;
      store.updateContact(c.id, { boxes });
      setStatus(e.isNew ? 'CAIXA ADICIONADA' : 'CAIXA ATUALIZADA', 'ok');
    };
    const cancel = () => { boxEdit = null; render(); };
    const card = h('div', { class: 'box-card', 'data-editing': '1' },
      h('div', { class: 'hd' },
        h('span', { class: 't-label-sm amber tn', text: `${pad(7 + index)} //` }),
        h('span', { class: 'acts' },
          h('button', { type: 'button', class: 'tiny-e', 'aria-label': 'Salvar caixa', onclick: save }, icon('check', 14)),
          h('button', { type: 'button', class: 'tiny-x', 'aria-label': 'Cancelar edição', onclick: cancel }, icon('close', 14)))),
      title, format, content);
    return card;
  }

  function boxes(c) {
    const wrap = h('div', { class: 'box-list' });
    c.boxes.forEach((b, i) => {
      if (boxEdit && !boxEdit.isNew && boxEdit.id === b.id) { wrap.append(boxEditor(c, i)); return; }
      wrap.append(h('div', { class: 'box-card' },
        h('div', { class: 'hd' },
          h('span', { class: 't-label-sm mute up tn', text: `${pad(7 + i)} // ${b.title}` }),
          h('span', { class: 'acts' },
            h('button', { type: 'button', class: 'tiny-e', 'aria-label': `Editar bloco ${pad(7 + i)}`, onclick: () => { boxEdit = { ...b, isNew: false }; render(); } }, icon('edit', 14)),
            h('button', { type: 'button', class: 'tiny-x', 'aria-label': `Remover bloco ${pad(7 + i)}`, onclick: () => {
              store.updateContact(c.id, { boxes: c.boxes.filter((x) => x.id !== b.id) });
              setStatus('CAIXA REMOVIDA', 'warn');
            } }, icon('close', 14)))),
        boxContent(b)));
    });
    if (boxEdit && boxEdit.isNew) wrap.append(boxEditor(c, c.boxes.length));
    if (!c.boxes.length && !boxEdit) wrap.append(h('span', { class: 't-body-sm mute', text: 'Nenhuma caixa de informação adicional.' }));
    return wrap;
  }

  function dangerZone(c) {
    return h('div', { class: 'insp-sec' },
      h('button', { type: 'button', class: 'btn t-label-sm tiny-x', style: { width: '100%' }, onclick: () => confirmDelete(c) }, icon('delete', 15), h('span', { text: 'EXCLUIR DOSSIÊ' })));
  }

  function confirmDelete(c) {
    openModal({
      title: 'EXCLUIR DOSSIÊ',
      body: [h('p', { class: 't-body-sm', text: `Remover ${c.code} · ${c.name}, seus vínculos, ocasiões e caixas? Esta ação não pode ser desfeita.` })],
      actions: [
        { spacer: true },
        { label: 'CANCELAR', onClick: (close) => close() },
        { label: 'EXCLUIR', danger: true, onClick: (close) => { const code = c.code; resetUi(); store.removeContact(c.id); setStatus(`${code} EXCLUÍDO`, 'warn'); close(); } }
      ]
    });
  }

  function render() {
    const c = store.contact(store.selectedId);
    if (!c) {
      root.classList.add('is-closed');
      currentId = null;
      return;
    }
    if (currentId !== c.id) { resetUi(); currentId = c.id; }
    root.classList.remove('is-closed');
    codeEl.textContent = `DOSSIÊ #${c.code}`;
    editBtn.textContent = editing ? 'Salvar' : 'Editar';
    editBtn.classList.toggle('hi', editing);
    cancelBtn.hidden = !editing;
    const scroll = body.scrollTop;
    body.replaceChildren(identity(c), occasions(c), connections(c), boxes(c), ...(editing ? [dangerZone(c)] : []));
    body.scrollTop = scroll;
  }

  function startEdit(c) {
    editing = true;
    draft = { name: c.name, dob: formatBR(c.dob), sectorId: c.sectorId, notes: c.notes || '' };
    render();
  }

  function saveEdit(c) {
    const name = draft.name.trim();
    const dob = parseBR(draft.dob);
    if (!name) { setStatus('NOME OBRIGATÓRIO', 'err'); return; }
    if (!dob) { setStatus('DATA DE NASCIMENTO INVÁLIDA // USE DD/MM/AAAA', 'err'); return; }
    if (ageOf(dob) === null) { setStatus('DATA DE NASCIMENTO NO FUTURO', 'err'); return; }
    const sectorChanged = draft.sectorId !== c.sectorId;
    const patch = { name, dob, sectorId: draft.sectorId || null, notes: draft.notes.trim() };
    editing = false;
    draft = null;
    store.updateContact(c.id, patch);
    if (sectorChanged && patch.sectorId) {
      const s = store.sector(patch.sectorId);
      if (s && Math.hypot(c.x - s.x, c.y - s.y) > s.r) {
        const ang = Math.random() * Math.PI * 2;
        const rad = s.r * (0.3 + Math.random() * 0.3);
        store.moveContacts([{ id: c.id, x: s.x + Math.cos(ang) * rad, y: s.y + Math.sin(ang) * rad }]);
        store.updateContact(c.id, {});
      }
    }
    setStatus(`${c.code} ATUALIZADO`, 'ok');
  }

  editBtn.addEventListener('click', () => {
    const c = store.contact(store.selectedId);
    if (!c) return;
    if (editing) saveEdit(c); else startEdit(c);
  });
  cancelBtn.addEventListener('click', () => { editing = false; draft = null; render(); });
  closeBtn.addEventListener('click', () => { resetUi(); store.select(null); });

  addBoxBtn.addEventListener('click', () => {
    const c = store.contact(store.selectedId);
    if (!c) return;
    boxEdit = { id: uid(), title: '', content: '', format: 'texto', isNew: true };
    render();
    const card = body.querySelector('[data-editing="1"]');
    if (card) { card.scrollIntoView({ block: 'nearest' }); const first = card.querySelector('input'); if (first) first.focus(); }
  });

  store.on('select', render);
  store.on('change', render);

  return { reset() { resetUi(); currentId = null; root.classList.add('is-closed'); body.replaceChildren(); } };
}
