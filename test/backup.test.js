// Sao lưu ra JSON rồi khôi phục phải trả lại đúng dữ liệu; xuất Excel chạy được qua chức năng /api/export.xlsx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../app/static/js/backend/api.js';
import { MemoryStore, SeqIds } from './support/memory-store.js';

const clock = { today: () => '2026-12-11', minute: () => '2026-12-11T09:30' };
const OWNER = { owner: true, email: 'chu@x.vn' };

function setup() {
  const store = new MemoryStore();
  store.put('members', 'chu@x.vn', { id: 1, name: 'Chủ', email: 'chu@x.vn', role: 'owner', property_ids: [], active: true });
  const b = createBackend({ store, ids: new SeqIds(), clock });
  const call = async (m, p, body = null, who = OWNER) => {
    const r = await b.handle(m, p, body, who);
    return r;
  };
  return { store, call };
}

async function fill(call) {
  const ok = async (...a) => {
    const r = await call(...a);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  const p1 = (await ok('POST', '/api/properties', { name: 'Nhà Một' })).id;
  const p2 = (await ok('POST', '/api/properties', { name: 'Nhà Hai', prices: { electricity: 4000, water: 20000 } })).id;
  const r1 = (await ok('POST', '/api/rooms', { code: 'P01', property_id: p1, rent: 2000000 })).id;
  const r2 = (await ok('POST', '/api/rooms', { code: 'P01', property_id: p2, rent: 1500000 })).id;
  const t1 = (await ok('POST', '/api/tenants', { room_id: r1, name: 'Lan', deposit: 1000000 })).id;
  const inv = (await ok('POST', '/api/invoices', { room_id: r1, tenant_id: t1, period: '2026-11', issue_date: '2026-11-05',
    rent: 2000000, elec_old: 1, elec_new: 11.5, elec_price: 3500, fees: [{ name: 'Rác', amount: 20000 }] })).ids[0];
  await ok('POST', '/api/payments', { invoice_id: inv, date: '2026-11-06', amount: 1500000, method: 'Tiền mặt' });
  await ok('POST', '/api/transactions', { type: 'chi', content: 'Thuế', date: '2026-11-07', amount: 300000 });
  await ok('PUT', '/api/readings', { room_id: r2, period: '2026-12', values: { elec_new: '42' } });
  await ok('POST', '/api/users', { name: 'An', email: 'an@x.vn', property_ids: [p1] });
  await ok('PUT', '/api/settings', { categories: ['Điện', 'Nước'] });
  return { p1, p2, r1, r2, inv };
}

const snapshot = (store) => {
  const out = {};
  for (const col of ['properties', 'rooms', 'tenants', 'invoices', 'payments', 'transactions', 'handovers', 'readings', 'members']) {
    out[col] = Object.fromEntries(store.all(col).map((r) => {
      const { updated_at, deleted, last_login, ...rest } = r;
      return [r.email || r.id || `${r.room_id}_${r.period}`, rest];
    }));
  }
  const { updated_at, ...settings } = store.config('settings');
  out.settings = settings;
  return out;
};

test('sao lưu rồi khôi phục trả lại đúng dữ liệu', async () => {
  const { store, call } = setup();
  const ids = await fill(call);
  const before = snapshot(store);
  const bk = await call('GET', '/api/backup');
  assert.equal(bk.status, 200);
  assert.equal(bk.body.filename, 'sao-luu-nha-tro-20261211.json');
  assert.equal(store.config('summary').last_backup, '2026-12-11T09:30');
  const file = JSON.parse(JSON.stringify(bk.body.backup)); // như khi lưu ra file rồi mở lại

  // Sửa linh tinh sau khi sao lưu.
  await call('POST', '/api/rooms', { code: 'P99', property_id: ids.p1 });
  await call('DELETE', `/api/invoices/${ids.inv}?with_payments=1`);
  await call('POST', '/api/users', { name: 'Bình', email: 'binh@x.vn', property_ids: [ids.p2] });
  await call('PUT', '/api/settings', { categories: ['Khác'] });
  assert.notDeepEqual(snapshot(store), before);

  const r = await call('POST', '/api/restore', file);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.counts.invoices, 1);
  assert.deepStrictEqual(snapshot(store), before);
  assert.deepEqual(store.config('people').list, { [store.get('members', 'an@x.vn').id]: { name: 'An', property_ids: [ids.p1], active: true } });
  assert.equal(store.config('summary').property_count, 2);
  const st = (await call('GET', '/api/state')).body;
  assert.equal(st.invoices[0].paid, 1500000);
  assert.equal(st.meta.last_backup, '2026-12-11T09:30');
});

test('khôi phục không xoá tài khoản chủ nhà đang dùng; từ chối file sai', async () => {
  const { store, call } = setup();
  await fill(call);
  const file = (await call('GET', '/api/backup')).body.backup;
  file.collections.members = file.collections.members.filter((m) => m.email !== 'chu@x.vn');
  assert.equal((await call('POST', '/api/restore', file)).status, 200);
  assert.ok(store.get('members', 'chu@x.vn'));
  for (const bad of [{}, { app: 'khác', format: 1, collections: {} }, { ...file, collections: { ...file.collections, rooms: 'x' } },
    { ...file, collections: { ...file.collections, rooms: [{ id: 'abc' }] } },
    { ...file, collections: { ...file.collections, properties: [] } }]) {
    const r = await call('POST', '/api/restore', bad);
    assert.equal(r.status, 400, JSON.stringify(r.body));
    assert.match(r.body.error, /File sao lưu không hợp lệ/);
  }
  const an = { owner: false, user: store.get('members', 'an@x.vn') };
  assert.equal((await call('GET', '/api/backup', null, an)).status, 403);
  assert.equal((await call('POST', '/api/restore', file, an)).status, 403);
});

test('xuất Excel: cả các nhà và riêng một nhà', async () => {
  const { call } = setup();
  const { p2 } = await fill(call);
  const all = await call('GET', '/api/export.xlsx');
  assert.equal(all.status, 200);
  assert.equal(all.body.filename, 'nha-tro-20261211.xlsx');
  assert.ok(all.body.data instanceof Uint8Array && all.body.data.length > 1000);
  assert.deepEqual([...all.body.data.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const one = await call('GET', `/api/export.xlsx?property_id=${p2}`);
  assert.equal(one.body.filename, 'nha-tro-hai-20261211.xlsx');
  assert.equal((await call('GET', '/api/export.xlsx?property_id=999')).status, 404);
});
