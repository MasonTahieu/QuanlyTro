// Kho dữ liệu trong bộ nhớ, cùng giao diện với kho Firestore, dùng để kiểm thử backend/api.js.
// Có thể nạp từ bảng của bản Python (fromPythonDump) để so kết quả hai bản.

const VOLATILE = new Set(['created_at']);

export class MemoryStore {
  constructor() {
    this.cols = new Map();
    this.commits = 0;
    this.now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
  }

  col(name) {
    if (!this.cols.has(name)) this.cols.set(name, new Map());
    return this.cols.get(name);
  }

  all(col) {
    return [...this.col(col).values()].filter((r) => !r.deleted);
  }

  get(col, key) {
    const r = this.col(col).get(String(key));
    return r && !r.deleted ? r : null;
  }

  config(name) {
    return this.get('config', name);
  }

  put(col, key, data) {
    this.col(col).set(String(key), data);
  }

  async commit(ops) {
    this.commits += 1;
    const stamp = this.now();
    for (const op of ops) {
      const c = this.col(op.col);
      const key = String(op.key);
      if (op.type === 'set') c.set(key, { ...op.data, updated_at: stamp });
      else if (op.type === 'update') {
        const old = c.get(key);
        if (!old) throw new Error(`update: không có ${op.col}/${key}`);
        c.set(key, { ...old, ...op.data, updated_at: stamp });
      } else if (op.type === 'delete') {
        const old = c.get(key);
        if (!old) throw new Error(`delete: không có ${op.col}/${key}`);
        c.set(key, { ...old, ...(op.data || {}), deleted: true, updated_at: stamp });
      } else if (op.type === 'remove') c.delete(key);
      else throw new Error(`thao tác lạ: ${op.type}`);
    }
  }

  async activity({ before = null, user = null, propertyId = null, limit = 200 } = {}) {
    let rows = this.all('activity');
    if (before) rows = rows.filter((r) => r.id < before);
    if (user === 'owner') rows = rows.filter((r) => r.user_id === null);
    else if (user !== null) rows = rows.filter((r) => r.user_id === user);
    if (propertyId) rows = rows.filter((r) => r.property_id === propertyId);
    return rows.sort((a, b) => b.id - a.id).slice(0, limit);
  }
}

// Mã số tăng dần như AUTOINCREMENT của SQLite (để hai bản cho cùng mã).
export class SeqIds {
  constructor(start = {}) {
    this.seq = { ...start };
  }

  next(col) {
    const name = col === 'members' ? 'users' : col;
    this.seq[name] = (this.seq[name] || 0) + 1;
    return this.seq[name];
  }
}

export const managerEmail = (id) => `u${id}@test.vn`;

// Chuyển các bảng của bản Python sang dạng lưu trên Firestore.
export function fromPythonDump(dump) {
  const store = new MemoryStore();
  const parse = (s, dflt) => {
    if (s === null || s === undefined) return dflt;
    try {
      return JSON.parse(s);
    } catch {
      return dflt;
    }
  };
  const roomProp = new Map(dump.rooms.map((r) => [r.id, r.property_id]));
  const clean = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !VOLATILE.has(k)));
  for (const p of dump.properties) store.put('properties', p.id, { ...clean(p), settings: parse(p.settings, {}), active: Boolean(p.active) });
  for (const r of dump.rooms) store.put('rooms', r.id, { ...clean(r), services: parse(r.services, null) });
  for (const t of dump.tenants) store.put('tenants', t.id, { ...clean(t), property_id: roomProp.get(t.room_id) ?? null });
  for (const i of dump.invoices) {
    const fees = parse(i.fees, []);
    store.put('invoices', i.id, { ...clean(i), fees: Array.isArray(fees) ? fees : [], property_id: roomProp.get(i.room_id) ?? null });
  }
  for (const p of dump.payments) store.put('payments', p.id, { ...clean(p), property_id: roomProp.get(p.room_id) ?? null });
  for (const t of dump.transactions) store.put('transactions', t.id, clean(t));
  for (const h of dump.handovers) store.put('handovers', h.id, clean(h));
  for (const r of dump.readings) {
    store.put('readings', `${r.room_id}_${r.period}`, { ...clean(r), property_id: roomProp.get(r.room_id) ?? null });
  }
  for (const a of dump.activity) store.put('activity', a.id, clean(a));
  const settings = {};
  for (const { key, value } of dump.settings) if (key !== 'remote') settings[key] = parse(value, null);
  store.put('config', 'settings', settings);
  for (const u of dump.users) {
    const email = managerEmail(u.id);
    store.put('members', email, {
      id: u.id, name: u.name, email, phone: u.phone, role: 'manager', property_ids: parse(u.property_ids, []),
      active: Boolean(u.active), last_login: u.last_login,
    });
  }
  store.put('members', 'owner@test.vn', { id: null, name: 'Chủ nhà', email: 'owner@test.vn', role: 'owner', active: true });
  const seq = Object.fromEntries(dump.sqlite_sequence.map((s) => [s.name, s.seq]));
  return { store, ids: new SeqIds(seq) };
}
