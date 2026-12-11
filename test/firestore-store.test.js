// Backend JS ghi lên Firestore (trình giả lập, có luật bảo mật thật) phải cho kết quả giống hệt khi chạy
// trên kho trong bộ nhớ, và không lần ghi hợp lệ nào bị luật chặn. Chạy bằng: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as fs from 'firebase/firestore';
import { createBackend } from '../app/static/js/backend/api.js';
import { createFirestoreStore } from '../app/static/js/backend/firestore-store.js';
import { MemoryStore, SeqIds } from './support/memory-store.js';

fs.setLogLevel('silent');

const OWNER = 'chu@nha.test';
const ANH = 'anh@nha.test';
const BINH = 'binh@nha.test';
const MEMBERS = {
  [OWNER]: { id: 1, name: 'Chủ nhà', email: OWNER, role: 'owner', property_ids: [], active: true },
  [ANH]: { id: 11, name: 'Anh', email: ANH, phone: '', role: 'manager', property_ids: [1], active: true },
  [BINH]: { id: 12, name: 'Bình', email: BINH, phone: '', role: 'manager', property_ids: [2], active: true },
};
const SEED = {
  members: MEMBERS,
  config: {
    settings: { categories: ['Khác', 'Sửa chữa'] },
    summary: { property_count: 2 },
    people: { list: { 11: { name: 'Anh', property_ids: [1], active: true }, 12: { name: 'Bình', property_ids: [2], active: true } } },
  },
  properties: {
    1: { id: 1, name: 'Nhà Một', code: 'N1', address: '', phone: '', owner: '', settings: {}, active: true, sort: 1, note: '' },
    2: { id: 2, name: 'Nhà Hai', code: 'N2', address: '', phone: '', owner: '', settings: {}, active: true, sort: 2, note: '' },
  },
  rooms: {
    101: { id: 101, property_id: 1, code: 'P01', name: 'P01', floor: '', area: null, rent: 2000000, services: null,
      elec_start: 10, water_start: 1, note: '' },
    201: { id: 201, property_id: 2, code: 'P01', name: 'P01', floor: '', area: 15.5, rent: 1500000, services: ['rac'],
      elec_start: null, water_start: null, note: '' },
  },
};
const VOLATILE = new Set(['updated_at', 'at', 'confirmed_at']);
const strip = (x) => {
  if (Array.isArray(x)) return x.map(strip);
  if (x && typeof x === 'object') {
    return Object.fromEntries(Object.entries(x).filter(([k]) => !VOLATILE.has(k)).map(([k, v]) => [k, strip(v)]));
  }
  return x;
};
const clock = { today: () => '2026-12-11', minute: () => '2026-12-11T09:00' };

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nhatro',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    const writes = [];
    for (const [col, docs] of Object.entries(SEED)) {
      for (const [key, data] of Object.entries(docs)) {
        writes.push(fs.setDoc(fs.doc(f, col, key), col === 'members' || col === 'config'
          ? data : { ...data, updated_at: fs.Timestamp.fromMillis(Date.parse('2026-12-01T00:00:00Z')) }));
      }
    }
    await Promise.all(writes);
  });
});

after(async () => {
  await env?.cleanup();
});

// Các thao tác của chủ nhà (chu), quản lý nhà 1 (anh), quản lý nhà 2 (binh).
function scenario() {
  const s = [];
  const add = (as, method, path, body) => s.push({ as, method, path, body });
  add('chu', 'PUT', '/api/properties/1', { prices: { electricity: 4000, water: 18000 },
    invoice: { rounding: 'nearest1000', footer: 'Cảm ơn', show_qr: true, transfer_note: '' } });
  add('chu', 'POST', '/api/rooms', { code: 'P02', property_id: 1, rent: 2200000 }); // 1001
  add('chu', 'POST', '/api/rooms', { code: 'P03', property_id: 1, rent: 2200000 }); // 1003
  add('chu', 'PUT', '/api/rooms/1001', { code: 'P02', property_id: 1, rent: 2300000, area: 18 });
  add('chu', 'PUT', '/api/readings', { room_id: 101, period: '2026-12', values: { elec_new: '55' } });
  add('anh', 'GET', '/api/state');
  add('anh', 'POST', '/api/tenants', { room_id: 101, name: 'Lan', deposit: 3000000, start_date: '2026-01-01' }); // 1005
  add('anh', 'PUT', '/api/tenants/1005', { room_id: 101, name: 'Lan Anh', deposit: 3000000, start_date: '2026-01-01' });
  add('chu', 'POST', '/api/tenants', { room_id: 1001, name: 'Minh', deposit: 2000000 }); // 1007
  add('chu', 'POST', '/api/payments', { room_id: 101, tenant_id: 1005, date: '2026-12-02', amount: 400000,
    method: 'Chuyển khoản' }); // 1009
  add('anh', 'PUT', '/api/readings', { room_id: 101, period: '2026-12', values: { water_new: '9' } });
  add('anh', 'POST', '/api/invoices', { room_id: 101, tenant_id: 1005, period: '2026-12', issue_date: '2026-12-05',
    elec_old: 10, elec_new: 55, elec_price: 4000, water_old: 1, water_new: 9, water_price: 18000, rent: 2000000,
    fees: [{ name: 'Rác', amount: 20000 }] }); // 1011
  add('chu', 'POST', '/api/payments', { invoice_id: 1011, date: '2026-12-06', amount: 500000, method: 'Tiền mặt' }); // 1013
  add('anh', 'POST', '/api/payments', { invoice_id: 1011, date: '2026-12-07', amount: 1000000, method: 'Tiền mặt',
    waive: 1000 }); // 1015
  add('anh', 'PUT', '/api/payments/1015', { date: '2026-12-07', amount: 1100000, method: 'Tiền mặt' });
  add('anh', 'PUT', '/api/payments/1013', { date: '2026-12-07', amount: 1 });
  add('anh', 'PUT', '/api/invoices/1011', { room_id: 101, tenant_id: null, tenant_name: 'Khách lẻ', period: '2026-12',
    issue_date: '2026-12-05', elec_old: 10, elec_new: 55, elec_price: 4000, rent: 2000000 });
  add('anh', 'POST', '/api/transactions', { type: 'chi', property_id: 1, content: 'Bóng đèn', date: '2026-12-08',
    amount: 50000 }); // 1018
  add('anh', 'PUT', '/api/transactions/1018', { type: 'chi', property_id: 1, content: 'Bóng đèn LED', date: '2026-12-08',
    amount: 60000 });
  add('anh', 'POST', '/api/transactions', { type: 'chi', content: 'Chung', date: '2026-12-08', amount: 1 });
  add('chu', 'POST', '/api/transactions', { type: 'chi', content: 'Thuế', date: '2026-12-08', amount: 900000 }); // 1020
  add('anh', 'POST', '/api/handovers', { amount: 300000, date: '2026-12-09' }); // 1022
  add('anh', 'POST', '/api/handovers', { amount: 100000, date: '2026-12-09' }); // 1024
  add('chu', 'POST', '/api/handovers/1022/confirm');
  add('anh', 'DELETE', '/api/handovers/1022');
  add('anh', 'DELETE', '/api/handovers/1024');
  add('chu', 'POST', '/api/handovers', { user_id: 12, amount: 50000, date: '2026-12-09' });
  add('anh', 'PUT', '/api/readings', { room_id: 1003, period: '2026-12', values: { elec_new: '7' } });
  add('anh', 'PUT', '/api/readings', { room_id: 1003, period: '2026-12', values: { elec_new: null } });
  add('anh', 'PUT', '/api/readings', { room_id: 1003, period: '2026-12', values: { elec_new: '8' } });
  add('anh', 'POST', '/api/tenants/1005/moveout', { date: '2026-12-10', apply_deposit: 200000, refund: 2000000,
    record_forfeit: true, note: 'Hỏng khoá' });
  add('binh', 'GET', '/api/state');
  add('binh', 'POST', '/api/tenants', { room_id: 201, name: 'Hà' });
  add('binh', 'POST', '/api/handovers', { amount: 20000, date: '2026-12-10' });
  add('chu', 'PUT', '/api/settings', { categories: ['Điện', 'Nước'], alerts: { contract_days: 45 } });
  add('chu', 'POST', '/api/users', { name: 'Cường', email: 'Cuong@Nha.Test', property_ids: [1, 2, 99] });
  add('chu', 'PUT', '/api/users/' + 'NEWUSER', { name: 'Cường', email: 'cuong2@nha.test', property_ids: [2] });
  add('chu', 'PUT', '/api/users/' + 'NEWUSER', { active: false });
  add('chu', 'DELETE', '/api/users/' + 'NEWUSER');
  add('chu', 'DELETE', '/api/users/11');
  add('chu', 'DELETE', '/api/invoices/1011?keep_payments=1');
  add('chu', 'DELETE', '/api/payments/1009');
  add('chu', 'DELETE', '/api/rooms/1003');
  add('chu', 'POST', '/api/properties', { name: 'Nhà Ba', copy_from: 1 });
  // Lập nhiều hoá đơn một lượt (hơn 500 lần ghi: hoá đơn + nhật ký).
  const items = [];
  for (let y = 2018; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      for (const room of [1001, 1003 - 2]) {
        const period = `${y}-${String(m).padStart(2, '0')}`;
        if (items.length < 300 && period < '2026-12') items.push({ room_id: room, period, issue_date: `${period}-05`, rent: 100000 });
      }
    }
  }
  add('chu', 'POST', '/api/invoices', { items });
  add('anh', 'GET', '/api/state');
  add('chu', 'GET', '/api/state');
  add('chu', 'GET', '/api/activity?limit=5');
  add('chu', 'GET', '/api/activity?user=11&limit=3');
  add('chu', 'GET', '/api/activity?property_id=1&limit=4');
  // Sao lưu, sửa vài thứ, rồi khôi phục: phải qua được luật bảo mật.
  add('chu', 'GET', '/api/backup');
  add('chu', 'POST', '/api/rooms', { code: 'P99', property_id: 2 });
  add('chu', 'POST', '/api/users', { name: 'Dũng', email: 'dung@nha.test', property_ids: [2] });
  add('chu', 'POST', '/api/restore', '$BACKUP');
  add('anh', 'GET', '/api/state');
  add('chu', 'GET', '/api/state');
  return s;
}

test('backend trên Firestore (có luật bảo mật) giống backend trên bộ nhớ', { timeout: 120_000 }, async () => {
  // Bản tham chiếu: kho trong bộ nhớ.
  const mem = new MemoryStore();
  for (const [col, docs] of Object.entries(SEED)) for (const [k, d] of Object.entries(docs)) mem.put(col, k, structuredClone(d));

  // Firestore: mỗi người một kho riêng (như mỗi người một máy), dùng chung bộ đếm mã số để so được.
  const fsIds = { n: 1000, next() { this.n += 1; return this.n; } };
  const people = { chu: OWNER, anh: ANH, binh: BINH };
  const stores = {};
  const backends = {};
  for (const [who, email] of Object.entries(people)) {
    const db = env.authenticatedContext(`u-${who}`, { email, email_verified: true }).firestore();
    const member = MEMBERS[email];
    const ident = member.role === 'owner' ? { owner: true, email } : { owner: false, user: member, email };
    stores[who] = createFirestoreStore({ db, fs, ident, commitWaitMs: 30_000 });
    backends[who] = createBackend({ store: stores[who], ids: fsIds, clock });
  }

  const memIdent = (who) => (who === 'chu' ? { owner: true, email: OWNER } : { owner: false, user: mem.get('members', people[who]) });
  // Bộ đếm của bản bộ nhớ phải chạy song song với bản Firestore: dùng cùng kiểu đếm.
  const memIdsCounter = { n: 1000, next() { this.n += 1; return this.n; } };
  const memB = createBackend({ store: mem, ids: memIdsCounter, clock });

  let newUser = null;
  let step = 0;
  const saved = {};
  for (const call of scenario()) {
    step += 1;
    const path = newUser ? call.path.replace('NEWUSER', newUser) : call.path;
    const label = `#${step} ${call.as} ${call.method} ${path}`;
    const body = (side) => (call.body === '$BACKUP' ? saved[side] : structuredClone(call.body ?? null));
    const expected = await memB.handle(call.method, path, body('mem'), memIdent(call.as));
    await stores[call.as].sync();
    const got = await backends[call.as].handle(call.method, path, body('fs'),
      call.as === 'chu' ? { owner: true, email: OWNER } : { owner: false, user: stores[call.as].get('members', people[call.as]) });
    assert.equal(got.status, expected.status, `${label}: ${JSON.stringify(got.body)} / ${JSON.stringify(expected.body)}`);
    assert.deepStrictEqual(strip(JSON.parse(JSON.stringify(got.body))), strip(JSON.parse(JSON.stringify(expected.body))), label);
    if (path === '/api/users' && got.status === 200 && !newUser) newUser = got.body.id;
    if (path === '/api/backup') {
      saved.mem = JSON.parse(JSON.stringify(expected.body.backup));
      saved.fs = JSON.parse(JSON.stringify(got.body.backup));
    }
  }
  assert.equal(memIdsCounter.n, fsIds.n, 'hai bản phải cấp cùng số mã');

  // Toàn bộ dữ liệu trên Firestore phải giống kho bộ nhớ (kể cả bản ghi đã đánh dấu xoá).
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    for (const col of ['properties', 'rooms', 'tenants', 'invoices', 'payments', 'transactions', 'handovers', 'readings',
      'activity', 'members', 'config']) {
      const res = await fs.getDocs(fs.collection(f, col));
      const got = Object.fromEntries(res.docs.map((d) => [d.id, strip(d.data())]));
      const want = Object.fromEntries([...mem.col(col).entries()].map(([k, v]) => [k, strip(v)]));
      assert.deepStrictEqual(got, JSON.parse(JSON.stringify(want)), `${col}: khác nhau`);
      if (col !== 'members' && col !== 'config') {
        for (const d of res.docs) assert.ok(d.data().updated_at || d.data().at, `${col}/${d.id} thiếu mốc giờ máy chủ`);
      }
    }
  });
});
