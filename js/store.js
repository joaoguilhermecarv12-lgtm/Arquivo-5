import { isConfigured, getSupabase, PORTRAIT_BUCKET } from './config.js';
import { uid, pad, today, isoOf, codeNum, setStatus } from './util.js';

const LOCAL_KEY = 'archive05.v1';
const DEMO_SESSION_KEY = 'archive05.demo.unlocked';

const listeners = new Map();
let sb = null;
let session = null;
let queue = Promise.resolve();
const moveTimers = new Map();
const pendingMoves = new Set();

const state = { contacts: [], connections: [], sectors: [] };
let selectedId = null;

function emit(evt, payload) {
  (listeners.get(evt) || []).forEach((fn) => {
    try { fn(payload); } catch (err) { console.error(err); }
  });
}

function dataUrlToBlob(dataUrl) {
  const [head, body] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
  const bin = atob(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function enqueue(fn, label) {
  queue = queue.then(fn).catch((err) => {
    console.error(err);
    setStatus(`FALHA AO SINCRONIZAR${label ? ' // ' + label : ''}: ${err.message || 'erro desconhecido'}`.toUpperCase(), 'err', 12000);
  });
  return queue;
}

function seedDob(age, daysAhead) {
  const t = today();
  const next = new Date(t.getFullYear(), t.getMonth(), t.getDate() + daysAhead);
  return isoOf(next.getFullYear() - (age + 1), next.getMonth() + 1, next.getDate());
}

function buildSeed() {
  const t = today();
  const dayIso = (offset) => {
    const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() - offset);
    return isoOf(d.getFullYear(), d.getMonth() + 1, d.getDate());
  };
  const sectors = [
    { id: uid(), name: 'FACULDADE', x: 320, y: 264, r: 208 },
    { id: uid(), name: 'FAMÍLIA', x: 636, y: 568, r: 176 }
  ];
  const mk = (n, name, age, ahead, sector, x, y, notes, extra = {}) => ({
    id: uid(), code: `ARQ-${pad(n)}`, name, dob: seedDob(age, ahead), sectorId: sectors[sector].id,
    photo: null, photoPath: null, notes, x, y, boxes: [], occasions: [], ...extra
  });
  const lucas = mk(1, 'Lucas Andrade', 21, 8, 0, 245, 235, 'Trabalha com segurança ofensiva. Prefere contato via Signal após as 19h.', {
    boxes: [
      { id: uid(), title: 'CONTATO & REDES', content: '@lucas.sec · +55 11 99412-0840', format: 'texto' },
      { id: uid(), title: 'PREFERÊNCIAS & DETALHES', content: 'Café sem açúcar, livros de criptografia.', format: 'texto' }
    ],
    occasions: [
      { id: uid(), title: 'Hackathon USP · Equipe Alpha', date: dayIso(49) },
      { id: uid(), title: 'Café no Centro · Projeto', date: dayIso(33) }
    ]
  });
  const mariana = mk(2, 'Mariana Costa', 22, 88, 0, 412, 182, 'Colega de turma desde o 2º semestre. Coordena o grupo de estudos.');
  const rafael = mk(3, 'Rafael Mendes', 20, 226, 0, 258, 394, 'Apresentado por Marcus Vieira. Especialista em redes e hardware.');
  const beatriz = mk(4, 'Beatriz Lima', 21, 54, 0, 400, 342, 'Parceira de laboratório em criptografia aplicada.');
  const gabriel = mk(5, 'Gabriel Andrade', 24, 157, 1, 572, 462, 'Irmão mais velho de Lucas Andrade. Atua em logística.');
  const helena = mk(6, 'Helena Andrade', 49, 291, 1, 720, 482, 'Mãe de Lucas e Gabriel. Contato de emergência principal.');
  const marcus = mk(7, 'Marcus Vieira', 23, 66, 1, 516, 594, 'Primo próximo. Fez a ponte entre Rafael Mendes e a faculdade.');
  const link = (a, b, label) => ({ id: uid(), a: a.id, b: b.id, label });
  return {
    sectors,
    contacts: [lucas, mariana, rafael, beatriz, gabriel, helena, marcus],
    connections: [
      link(lucas, mariana, 'Faculdade'), link(lucas, gabriel, 'Irmãos'), link(lucas, beatriz, 'Faculdade'),
      link(rafael, marcus, 'Indicação'), link(gabriel, helena, 'Mãe'), link(lucas, helena, 'Mãe')
    ]
  };
}

const local = {
  load() {
    try {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (raw) return JSON.parse(raw);
    } catch (err) {
      console.error(err);
      setStatus('DADOS LOCAIS ILEGÍVEIS // REINICIANDO BASE DE DEMONSTRAÇÃO', 'warn', 10000);
    }
    const seed = buildSeed();
    localStorage.setItem(LOCAL_KEY, JSON.stringify(seed));
    return seed;
  },
  save() {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(state));
    } catch (err) {
      setStatus('ARMAZENAMENTO LOCAL CHEIO // REMOVA RETRATOS OU EXPORTE O BACKUP', 'err', 12000);
    }
  }
};

const contactRow = (c) => ({
  id: c.id, code: c.code, name: c.name, dob: c.dob || null, sector_id: c.sectorId || null,
  photo_path: c.photoPath || null, notes: c.notes || '', x: c.x, y: c.y, boxes: c.boxes || []
});

const cloud = {
  async load() {
    const [s, c, k, o] = await Promise.all([
      sb.from('sectors').select('*').order('created_at'),
      sb.from('contacts').select('*').order('created_at'),
      sb.from('connections').select('*'),
      sb.from('occasions').select('*').order('occurred_on')
    ]);
    for (const r of [s, c, k, o]) if (r.error) throw r.error;
    const occByContact = new Map();
    for (const row of o.data) {
      if (!occByContact.has(row.contact_id)) occByContact.set(row.contact_id, []);
      occByContact.get(row.contact_id).push({ id: row.id, title: row.title, date: row.occurred_on });
    }
    const contacts = c.data.map((row) => ({
      id: row.id, code: row.code, name: row.name, dob: row.dob, sectorId: row.sector_id,
      photoPath: row.photo_path, photo: null, notes: row.notes || '', x: row.x, y: row.y,
      boxes: Array.isArray(row.boxes) ? row.boxes : [], occasions: occByContact.get(row.id) || []
    }));
    const paths = contacts.map((x) => x.photoPath).filter(Boolean);
    if (paths.length) {
      const { data } = await sb.storage.from(PORTRAIT_BUCKET).createSignedUrls(paths, 3600);
      const map = new Map((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
      contacts.forEach((x) => { x.photo = map.get(x.photoPath) || null; });
    }
    return {
      sectors: s.data.map((r) => ({ id: r.id, name: r.name, x: r.x, y: r.y, r: r.r })),
      contacts,
      connections: k.data.map((r) => ({ id: r.id, a: r.a, b: r.b, label: r.label }))
    };
  },
  async uploadPhoto(id, dataUrl) {
    const path = `${session.user.id}/${id}.jpg`;
    const { error } = await sb.storage.from(PORTRAIT_BUCKET).upload(path, dataUrlToBlob(dataUrl), { upsert: true, contentType: 'image/jpeg' });
    if (error) throw error;
    return path;
  },
  async removePhoto(path) {
    if (path) await sb.storage.from(PORTRAIT_BUCKET).remove([path]);
  },
  async upsertContact(c) {
    const { error } = await sb.from('contacts').upsert(contactRow(c));
    if (error) throw error;
  },
  async setOccasions(contactId, list) {
    const del = await sb.from('occasions').delete().eq('contact_id', contactId);
    if (del.error) throw del.error;
    if (!list.length) return;
    const { error } = await sb.from('occasions').insert(list.map((o) => ({ id: o.id, contact_id: contactId, title: o.title, occurred_on: o.date })));
    if (error) throw error;
  },
  async deleteContact(id) {
    const { error } = await sb.from('contacts').delete().eq('id', id);
    if (error) throw error;
  },
  async upsertConnection(k) {
    const { error } = await sb.from('connections').upsert({ id: k.id, a: k.a, b: k.b, label: k.label });
    if (error) throw error;
  },
  async deleteConnection(id) {
    const { error } = await sb.from('connections').delete().eq('id', id);
    if (error) throw error;
  },
  async upsertSector(s) {
    const { error } = await sb.from('sectors').upsert({ id: s.id, name: s.name, x: s.x, y: s.y, r: s.r });
    if (error) throw error;
  },
  async deleteSector(id) {
    const { error } = await sb.from('sectors').delete().eq('id', id);
    if (error) throw error;
  },
  async setSectorMembers(sectorId, ids, previous) {
    const drop = previous.filter((i) => !ids.includes(i));
    if (drop.length) {
      const r = await sb.from('contacts').update({ sector_id: null }).in('id', drop);
      if (r.error) throw r.error;
    }
    if (ids.length) {
      const r = await sb.from('contacts').update({ sector_id: sectorId }).in('id', ids);
      if (r.error) throw r.error;
    }
  },
  async positions(rows) {
    await Promise.all(rows.map(async (r) => {
      const { error } = await sb.from('contacts').update({ x: r.x, y: r.y }).eq('id', r.id);
      if (error) throw error;
    }));
  }
};

const isCloud = () => isConfigured && sb !== null;

function commit(cloudFn, label) {
  emit('change');
  if (isCloud()) enqueue(cloudFn, label);
  else local.save();
}

export const store = {
  state,

  get mode() { return isConfigured ? 'cloud' : 'local'; },
  get selectedId() { return selectedId; },

  on(evt, fn) {
    if (!listeners.has(evt)) listeners.set(evt, []);
    listeners.get(evt).push(fn);
    return () => listeners.set(evt, listeners.get(evt).filter((f) => f !== fn));
  },

  async init() {
    if (isConfigured) {
      sb = await getSupabase();
      const { data } = await sb.auth.getSession();
      session = data.session;
      sb.auth.onAuthStateChange((evt, s) => {
        session = s;
        if (evt === 'SIGNED_OUT') emit('locked');
      });
      return !!session;
    }
    return sessionStorage.getItem(DEMO_SESSION_KEY) === '1';
  },

  async signIn(email, password) {
    if (!isConfigured) {
      if (!email || !password) return { ok: false, error: 'CREDENCIAIS INCOMPLETAS' };
      sessionStorage.setItem(DEMO_SESSION_KEY, '1');
      return { ok: true };
    }
    try {
      if (!sb) sb = await getSupabase();
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) return { ok: false, error: 'CREDENCIAIS RECUSADAS' };
      session = data.session;
      return { ok: true };
    } catch (err) {
      return { ok: false, error: 'SERVIDOR INACESSÍVEL // VERIFIQUE A CONEXÃO' };
    }
  },

  async signOut() {
    selectedId = null;
    state.contacts = []; state.connections = []; state.sectors = [];
    if (isConfigured && sb) {
      try { await sb.auth.signOut(); } catch (err) { console.error(err); }
      session = null;
    } else {
      sessionStorage.removeItem(DEMO_SESSION_KEY);
    }
  },

  async load() {
    const data = isCloud() ? await cloud.load() : local.load();
    state.contacts = data.contacts || [];
    state.connections = data.connections || [];
    state.sectors = data.sectors || [];
    selectedId = null;
    emit('change');
  },

  contact: (id) => state.contacts.find((c) => c.id === id) || null,
  sector: (id) => state.sectors.find((s) => s.id === id) || null,
  membersOf: (sectorId) => state.contacts.filter((c) => c.sectorId === sectorId),
  linksOf: (id) => state.connections.filter((k) => k.a === id || k.b === id),
  nextCode: () => `ARQ-${pad(Math.max(0, ...state.contacts.map((c) => codeNum(c.code))) + 1)}`,

  select(id) {
    selectedId = id;
    emit('select', id);
  },

  addContact(data, links = []) {
    const c = {
      id: uid(), code: this.nextCode(), name: data.name, dob: data.dob || null, sectorId: data.sectorId || null,
      photo: data.photo || null, photoPath: null, notes: data.notes || '', x: data.x, y: data.y,
      boxes: data.boxes || [], occasions: data.occasions || []
    };
    state.contacts.push(c);
    const created = links.filter((l) => l.id && l.id !== c.id).map((l) => ({ id: uid(), a: c.id, b: l.id, label: l.label || '' }));
    state.connections.push(...created);
    commit(async () => {
      if (c.photo && c.photo.startsWith('data:')) c.photoPath = await cloud.uploadPhoto(c.id, c.photo);
      await cloud.upsertContact(c);
      await cloud.setOccasions(c.id, c.occasions);
      for (const k of created) await cloud.upsertConnection(k);
    }, c.code);
    return c;
  },

  updateContact(id, patch) {
    const c = this.contact(id);
    if (!c) return;
    Object.assign(c, patch);
    commit(async () => {
      await cloud.upsertContact(c);
      if ('occasions' in patch) await cloud.setOccasions(c.id, c.occasions);
    }, c.code);
  },

  moveContacts(rows) {
    rows.forEach((r) => {
      const c = this.contact(r.id);
      if (c) { c.x = Math.round(r.x); c.y = Math.round(r.y); }
    });
    if (isCloud()) {
      rows.forEach((r) => pendingMoves.add(r.id));
      clearTimeout(moveTimers.get('pos'));
      moveTimers.set('pos', setTimeout(() => {
        const batch = [...pendingMoves].map((id) => this.contact(id)).filter(Boolean).map((c) => ({ id: c.id, x: c.x, y: c.y }));
        pendingMoves.clear();
        if (batch.length) enqueue(() => cloud.positions(batch), 'POSIÇÃO');
      }, 250));
    } else {
      local.save();
    }
  },

  removeContact(id) {
    const c = this.contact(id);
    if (!c) return;
    state.contacts = state.contacts.filter((x) => x.id !== id);
    state.connections = state.connections.filter((k) => k.a !== id && k.b !== id);
    if (selectedId === id) this.select(null);
    commit(async () => {
      await cloud.deleteContact(id);
      await cloud.removePhoto(c.photoPath);
    }, c.code);
  },

  addConnection(a, b, label) {
    if (!a || !b || a === b) return null;
    const exists = state.connections.find((k) => (k.a === a && k.b === b) || (k.a === b && k.b === a));
    if (exists) {
      exists.label = label || exists.label;
      commit(() => cloud.upsertConnection(exists), 'VÍNCULO');
      return exists;
    }
    const k = { id: uid(), a, b, label: label || '' };
    state.connections.push(k);
    commit(() => cloud.upsertConnection(k), 'VÍNCULO');
    return k;
  },

  removeConnection(id) {
    state.connections = state.connections.filter((k) => k.id !== id);
    commit(() => cloud.deleteConnection(id), 'VÍNCULO');
  },

  addSector({ name, x, y, r }, memberIds = []) {
    const s = { id: uid(), name, x, y, r };
    state.sectors.push(s);
    memberIds.forEach((id) => { const c = this.contact(id); if (c) c.sectorId = s.id; });
    commit(async () => {
      await cloud.upsertSector(s);
      await cloud.setSectorMembers(s.id, memberIds, []);
    }, 'SETOR');
    return s;
  },

  updateSector(id, patch, memberIds = null) {
    const s = this.sector(id);
    if (!s) return;
    Object.assign(s, patch);
    let previous = [];
    if (memberIds) {
      previous = this.membersOf(id).map((c) => c.id);
      state.contacts.forEach((c) => {
        if (memberIds.includes(c.id)) c.sectorId = id;
        else if (c.sectorId === id) c.sectorId = null;
      });
    }
    commit(async () => {
      await cloud.upsertSector(s);
      if (memberIds) await cloud.setSectorMembers(id, memberIds, previous);
    }, 'SETOR');
  },

  moveSector(id, patch, moved) {
    const s = this.sector(id);
    if (!s) return;
    Object.assign(s, patch);
    if (moved?.length) this.moveContacts(moved);
    if (isCloud()) enqueue(() => cloud.upsertSector(s), 'SETOR');
    else local.save();
  },

  removeSector(id) {
    state.sectors = state.sectors.filter((s) => s.id !== id);
    state.contacts.forEach((c) => { if (c.sectorId === id) c.sectorId = null; });
    commit(() => cloud.deleteSector(id), 'SETOR');
  },

  exportData() {
    return {
      app: 'ARCHIVE-05',
      exportedAt: new Date().toISOString(),
      sectors: state.sectors,
      contacts: state.contacts.map((c) => ({ ...c, photo: c.photo && c.photo.startsWith('data:') ? c.photo : null })),
      connections: state.connections
    };
  }
};
