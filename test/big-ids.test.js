// Trên app thật, mã bản ghi mới tạo theo thời gian (Date.now() * 1000 + số ngẫu nhiên, khoảng 1,8e15),
// lớn hơn nhiều so với 1, 2, 3 của bộ kiểm thử. Mọi chức năng phải nhận được mã lớn như vậy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../app/static/js/backend/api.js';
import { MemoryStore } from './support/memory-store.js';

// Giống timeIds trong firestore-store.js (không nhập file đó để khỏi kéo theo thư viện Firebase).
const bigIds = {
  last: 0,
  next() {
    let id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    if (id <= this.last) id = this.last + 1;
    this.last = id;
    return id;
  },
};

test('mã bản ghi lớn (như trên app thật) dùng được ở mọi chức năng', async () => {
  const store = new MemoryStore();
  store.put('members', 'chu@x.vn', { id: 1, name: 'Chủ', email: 'chu@x.vn', role: 'owner', property_ids: [], active: true });
  const b = createBackend({ store, ids: bigIds, clock: { today: () => '2026-12-11', minute: () => '2026-12-11T09:30' } });
  const OWNER = { owner: true, email: 'chu@x.vn' };
  const ok = async (m, p, body = null, who = OWNER) => {
    const r = await b.handle(m, p, body, who);
    assert.equal(r.status, 200, `${m} ${p}: ${JSON.stringify(r.body)}`);
    return r.body;
  };

  const p1 = (await ok('POST', '/api/properties', { name: 'Nhà Một' })).id;
  assert.ok(p1 > 1e15, 'mã nhà phải là số lớn như trên app thật');
  const p2 = (await ok('POST', '/api/properties', { name: 'Nhà Hai', copy_from: p1 })).id;
  await ok('PUT', `/api/properties/${p2}`, { name: 'Nhà Hai', address: 'Số 2' });
  const r1 = (await ok('POST', '/api/rooms', { code: 'P01', property_id: p1, rent: 2000000 })).id;
  const r2 = (await ok('POST', '/api/rooms', { code: 'P02', property_id: p1, rent: 1500000 })).id;
  await ok('PUT', `/api/rooms/${r2}`, { code: 'P02', rent: 1600000 });
  const t1 = (await ok('POST', '/api/tenants', { room_id: r1, name: 'Lan', deposit: 1000000 })).id;
  const t2 = (await ok('POST', '/api/tenants', { room_id: r2, name: 'Minh' })).id;
  await ok('PUT', `/api/tenants/${t2}`, { room_id: r2, name: 'Minh', phone: '0900000000' });
  await ok('PUT', '/api/readings', { room_id: r1, period: '2026-11', values: { elec_new: '12' } });
  const invBody = { room_id: r1, tenant_id: t1, period: '2026-11', issue_date: '2026-11-05',
    rent: 2000000, elec_old: 1, elec_new: 12, elec_price: 3500 };
  const inv = (await ok('POST', '/api/invoices', invBody)).ids[0];
  await ok('PUT', `/api/invoices/${inv}`, { ...invBody, adjust: -10000 });
  const payBody = { invoice_id: inv, date: '2026-11-06', amount: 500000, method: 'Tiền mặt' };
  const pay = (await ok('POST', '/api/payments', payBody)).id;
  await ok('PUT', `/api/payments/${pay}`, { ...payBody, amount: 600000 });
  await ok('POST', '/api/payments', { room_id: r1, tenant_id: t1, date: '2026-11-07', amount: 100000, method: 'Chuyển khoản' });
  const txBody = { type: 'chi', content: 'Sửa điện', date: '2026-11-08', amount: 200000, room_id: r1 };
  const tx = (await ok('POST', '/api/transactions', txBody)).id;
  await ok('POST', '/api/transactions', { type: 'chi', content: 'Thuế', date: '2026-11-08', amount: 300000, property_id: p2 });
  await ok('PUT', `/api/transactions/${tx}`, { ...txBody, amount: 250000 });

  const u = (await ok('POST', '/api/users', { name: 'An', email: 'an@x.vn', property_ids: [p1, p2] })).id;
  await ok('PUT', `/api/users/${u}`, { name: 'An', email: 'an@x.vn', property_ids: [p1] });
  assert.deepEqual(store.get('members', 'an@x.vn').property_ids, [p1]);
  const an = { email: 'an@x.vn', user: store.get('members', 'an@x.vn') };
  await ok('POST', '/api/transactions', { type: 'thu', content: 'Gửi xe', date: '2026-11-09', amount: 50000, room_id: r2 }, an);
  const h1 = (await ok('POST', '/api/handovers', { amount: 50000, date: '2026-11-10' }, an)).id;
  await ok('POST', `/api/handovers/${h1}/confirm`);
  const h2 = (await ok('POST', '/api/handovers', { user_id: u, amount: 10000, date: '2026-11-11' })).id;
  await ok('DELETE', `/api/handovers/${h2}`);

  const log = await ok('GET', `/api/activity?property_id=${p1}&limit=3`);
  const rows = log.items || log.rows || log;
  assert.ok(Array.isArray(rows) && rows.length === 3, JSON.stringify(log).slice(0, 200));
  await ok('GET', `/api/activity?user=${u}&before=${rows[2].id}&limit=5`);
  await ok('GET', `/api/export.xlsx?property_id=${p1}`);

  await ok('POST', `/api/tenants/${t2}/moveout`, { date: '2026-11-30' });
  await ok('DELETE', `/api/transactions/${tx}`);
  await ok('DELETE', `/api/payments/${pay}`);
  await ok('DELETE', `/api/invoices/${inv}?with_payments=1`);

  const st = await ok('GET', '/api/state');
  assert.equal(st.rooms.length, 2);
  assert.ok(st.rooms.every((r) => r.property_id === p1));
});
