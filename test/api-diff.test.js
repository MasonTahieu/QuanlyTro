// So sánh chéo các chức năng /api/... : cùng một chuỗi thao tác (chủ nhà và hai người quản lý) chạy trên
// máy chủ Python cũ (test/py/api_driver.py) và backend JS mới (app/static/js/backend/api.js).
// Mỗi phản hồi và toàn bộ dữ liệu cuối cùng phải giống nhau, trừ các mốc thời gian.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBackend } from '../app/static/js/backend/api.js';
import { fromPythonDump, managerEmail } from './support/memory-store.js';

const DRIVER = fileURLToPath(new URL('./py/api_driver.py', import.meta.url));
const VOLATILE = new Set(['at', 'created_at', 'updated_at', 'confirmed_at', 'last_login']);
// Trường chỉ bản JS có (cho tờ khai tạm trú, thêm sau khi bỏ bản Python).
const JS_EXTRA = new Set(['property_id', 'deleted', 'email', 'gender', 'residence_status', 'residence_date',
  'residence_until', 'ward', 'province', 'owner_id_number']);

function startDriver() {
  const proc = spawn('python3', ['-I', DRIVER], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: proc.stdout });
  const waiting = [];
  lines.on('line', (l) => waiting.shift()(JSON.parse(l)));
  return {
    send(msg) {
      return new Promise((resolve) => {
        waiting.push(resolve);
        proc.stdin.write(JSON.stringify(msg) + '\n');
      });
    },
    close() {
      proc.stdin.end();
    },
  };
}

const local = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const clock = { today: () => local(), minute: () => `${local()}T00:00` };

// Đưa bản JS về cùng dạng bản Python: bỏ mốc thời gian, bỏ các trường chỉ bản JS có.
function align(js, py, path = '') {
  if (Array.isArray(js) && Array.isArray(py)) return js.map((x, i) => align(x, py[i], `${path}[${i}]`));
  if (js && py && typeof js === 'object' && typeof py === 'object' && !Array.isArray(js) && !Array.isArray(py)) {
    const out = {};
    for (const [k, v] of Object.entries(js)) {
      if (VOLATILE.has(k)) continue;
      if (!(k in py) && JS_EXTRA.has(k)) continue;
      out[k] = k in py ? align(v, py[k], `${path}.${k}`) : v;
    }
    return out;
  }
  return js;
}

function strip(py) {
  if (Array.isArray(py)) return py.map(strip);
  if (py && typeof py === 'object') {
    return Object.fromEntries(Object.entries(py).filter(([k]) => !VOLATILE.has(k)).map(([k, v]) => [k, strip(v)]));
  }
  return py;
}

const norm = (x) => JSON.parse(JSON.stringify(x));

function stateView(s) {
  const out = { ...s };
  out.users = (s.users || []).map((u) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role,
    property_ids: u.property_ids, active: u.active }));
  const { remote, ...settings } = s.settings || {};
  out.settings = settings;
  const u = s.meta.user;
  out.meta = { today: s.meta.today, user: { id: u.id, name: u.name, role: u.role, property_ids: u.property_ids } };
  return out;
}

async function runScenario(t, open) {
  const driver = startDriver();
  try {
    await driver.send(open);
    const dump0 = await driver.send({ op: 'dump' });
    const { store, ids } = fromPythonDump(dump0);
    const backend = createBackend({ store, ids, clock });
    let step = 0;

    const ident = (as) => (as === null ? { owner: true } : { owner: false, user: store.get('members', managerEmail(as)) });

    async function both(as, method, path, body = undefined) {
      step += 1;
      const label = `#${step} ${as === null ? 'chủ' : `QL${as}`} ${method} ${path}`;
      const py = await driver.send({ op: 'req', method, path, body, as });
      const js = await backend.handle(method, path, body === undefined ? null : structuredClone(body), ident(as));
      assert.notEqual(py.status, 500, `${label}: Python lỗi ${JSON.stringify(py.body)}`);
      assert.equal(js.status, py.status, `${label}: mã trả về ${js.status} khác ${py.status} ${JSON.stringify([js.body, py.body])}`);
      let jb = norm(js.body);
      let pb = norm(py.body);
      if (path === '/api/state' && py.status === 200) {
        jb = stateView(jb);
        pb = stateView(pb);
      }
      assert.deepStrictEqual(align(jb, pb), strip(pb), label);
      return { status: py.status, ...py.body };
    }

    async function ok(...args) {
      const r = await both(...args);
      assert.equal(r.status, 200, `bước #${step} cần thành công: ${JSON.stringify(r)}`);
      return r;
    }

    async function addManager(id, name, propertyIds) {
      await driver.send({ op: 'user', id, name, property_ids: propertyIds });
      store.put('members', managerEmail(id), { id, name, email: managerEmail(id), phone: '', role: 'manager',
        property_ids: propertyIds, active: true, last_login: null });
      ids.seq.users = Math.max(ids.seq.users || 0, id);
    }

    await scenario({ both, ok, addManager, store, t });

    // Dữ liệu cuối cùng của hai bản phải như nhau.
    const final = fromPythonDump(await driver.send({ op: 'dump' })).store;
    for (const col of ['properties', 'rooms', 'tenants', 'invoices', 'payments', 'transactions', 'handovers',
      'readings', 'activity', 'members', 'config']) {
      const byKey = (s) => new Map([...s.col(col).entries()].filter(([k, r]) => !r.deleted && !(col === 'config' && (k === 'people' || k === 'summary'))));
      const py = byKey(final);
      const js = byKey(store);
      assert.deepStrictEqual([...js.keys()].sort(), [...py.keys()].sort(), `${col}: khác danh sách bản ghi`);
      for (const [k, pr] of py) {
        const p = norm(pr);
        assert.deepStrictEqual(align(norm(js.get(k)), p), strip(p), `${col}/${k}: khác nội dung`);
      }
    }
    return step;
  } finally {
    driver.close();
  }
}

// Chuỗi thao tác: đi qua mọi chức năng, cả các trường hợp bị từ chối.
async function scenario({ both, ok, addManager }) {
  const today = local();
  const period = today.slice(0, 7);
  let st = await both(null, 'GET', '/api/state');
  const p1 = st.properties[0].id;

  // Nhà
  await both(null, 'POST', '/api/properties', { name: '' });
  await both(null, 'POST', '/api/properties', { name: 'Nhà X', code: st.properties[0].code });
  await both(null, 'POST', '/api/properties', { name: 'Nhà X', code: 'quá-dài-123' });
  const p2 = (await ok(null, 'POST', '/api/properties', { name: 'Hoa Mai Homes', copy_from: p1,
    prices: { electricity: '4000', water: 20000 } })).id;
  const p3 = (await ok(null, 'POST', '/api/properties', { name: 'Nhà 3', copy_from: 0 })).id;
  await both(null, 'PUT', `/api/properties/${p2}`, { invoice: { rounding: 'nearest1000', footer: 'Cảm ơn', show_qr: 0,
    transfer_note: '' }, bank: { bin: '970 436', bank_name: 'VCB', account: '0123 456', holder: 'A' },
  services: [{ name: 'Internet', price: 50000 }, { name: 'Internet', price: 1, per: 'person' }, { name: '' }, 'x'] });
  await both(null, 'PUT', `/api/properties/${p2}`, { name: 'Hoa Mai', code: 'hm', address: 'Số 1' });
  await both(null, 'PUT', `/api/properties/${p3}`, { name: 'Nhà 3', code: 'HM' });
  await both(null, 'PUT', `/api/properties/${p3}`, { sort: 9, active: false });
  await both(null, 'PUT', `/api/properties/${p3}`, { active: true });
  await both(null, 'DELETE', `/api/properties/${p3}`);
  await both(null, 'DELETE', '/api/properties/999999');

  await addManager(901, 'An', [p1]);
  await addManager(902, 'Bình', [p2]);
  await both(901, 'GET', '/api/state');
  await both(902, 'GET', '/api/state');
  await both(901, 'PUT', `/api/properties/${p1}`, { name: 'Đổi tên' });

  // Phòng
  await both(902, 'POST', '/api/rooms', { code: 'Z1', property_id: p2 });
  await both(null, 'POST', '/api/rooms', { code: '', property_id: p2 });
  await both(null, 'POST', '/api/rooms', { code: 'A01' });
  await both(null, 'POST', '/api/rooms', { code: 'A01', property_id: 999 });
  const a01 = (await ok(null, 'POST', '/api/rooms', { code: 'A01', property_id: p2, rent: '2500000', area: '12.345',
    services: ['internet', '', 'rac'], elec_start: 100, water_start: '5.5', floor: '1' })).id;
  await both(null, 'POST', '/api/rooms', { code: 'a01', property_id: p2 });
  await both(null, 'POST', '/api/rooms', { code: 'B02', property_id: p2, rent: 1800000, area: -1 });
  const b02 = (await ok(null, 'POST', '/api/rooms', { code: 'B02', property_id: p2, rent: 1800000 })).id;
  const b03 = (await ok(null, 'POST', '/api/rooms', { code: 'B03', property_id: p2, rent: 1800000 })).id;
  await both(null, 'PUT', `/api/rooms/${a01}`, { code: 'A01', name: 'Phòng góc', rent: 2600000, services: null });
  await both(null, 'PUT', `/api/rooms/${b02}`, { code: 'A01' });

  // Người thuê
  await both(901, 'POST', '/api/tenants', { room_id: a01, name: 'Khách lạ' });
  await both(902, 'POST', '/api/tenants', { room_id: a01, name: '' });
  await both(902, 'POST', '/api/tenants', { room_id: a01, name: 'Lan', start_date: '2026-05-01', end_date: '2026-04-01' });
  const lan = (await ok(902, 'POST', '/api/tenants', { room_id: a01, name: 'Lan', phone: '0900', deposit: '3000000',
    start_date: '2026-01-01', end_date: '2027-01-01', occupants: 2, birth_date: '2000-02-29' })).id;
  const minh = (await ok(null, 'POST', '/api/tenants', { room_id: b02, name: 'Minh', deposit: 2000000,
    start_date: '2026-03-15' })).id;
  const tam = (await ok(null, 'POST', '/api/tenants', { room_id: b03, name: 'Tâm' })).id;
  await both(902, 'PUT', `/api/tenants/${lan}`, { room_id: a01, name: 'Lan Anh', deposit: 3000000,
    start_date: '2026-01-01', status: 'xx' });
  await both(902, 'PUT', `/api/tenants/${lan}`, { room_id: a01, name: 'Lan Anh', deposit: 3000000,
    start_date: '2026-01-01', end_date: '2027-01-01' });
  await both(null, 'PUT', `/api/tenants/${tam}`, { room_id: b03, name: 'Tâm', status: 'left', deposit_refund: 0 });
  await both(null, 'PUT', `/api/tenants/${tam}`, { room_id: b03, name: 'Tâm', status: 'active' });
  await both(902, 'DELETE', `/api/tenants/${tam}`);
  await both(null, 'DELETE', `/api/tenants/${tam}`);
  await both(null, 'DELETE', `/api/rooms/${b03}`);
  await both(null, 'DELETE', `/api/rooms/${a01}`);

  // Chỉ số điện nước ghi dở
  await both(902, 'PUT', '/api/readings', { room_id: a01, period, values: {} });
  await both(901, 'PUT', '/api/readings', { room_id: a01, period, values: { elec_new: '120' } });
  await both(902, 'PUT', '/api/readings', { room_id: a01, period, values: { elec_new: ' 120.5 ', water_new: '8' } });
  await both(902, 'PUT', '/api/readings', { room_id: a01, period: '2026-13', values: { elec_new: '1' } });
  await both(902, 'PUT', '/api/readings', { room_id: b02, period, values: { elec_new: '50', elec_old: '40' } });
  await both(902, 'PUT', '/api/readings', { room_id: b02, period, values: { elec_new: null, elec_old: '' } });
  await both(902, 'GET', '/api/state');

  // Hoá đơn
  const inv = (o = {}) => ({ room_id: a01, tenant_id: lan, period, issue_date: today, elec_old: 100, elec_new: 120.5,
    elec_price: 4000, water_old: 5.5, water_new: 8, water_price: 20000, rent: 2600000,
    fees: [{ name: 'Internet', amount: 50000 }, { name: '', amount: 0 }], ...o });
  await both(901, 'POST', '/api/invoices', inv());
  await both(902, 'POST', '/api/invoices', inv({ elec_new: 90 }));
  await both(902, 'POST', '/api/invoices', inv({ tenant_id: minh }));
  await both(902, 'POST', '/api/invoices', inv({ adjust: -9000000 }));
  await both(902, 'POST', '/api/invoices', { items: [] });
  await both(902, 'POST', '/api/invoices', { items: ['x'] });
  const i1 = (await ok(902, 'POST', '/api/invoices', inv())).ids[0];
  await both(902, 'POST', '/api/invoices', inv());
  await both(902, 'PUT', '/api/readings', { room_id: a01, period, values: { elec_new: '1' } });
  const batch = await both(902, 'POST', '/api/invoices', { items: [
    inv({ allow_duplicate: true, note: 'Thêm' }),
    inv({ room_id: b02, tenant_id: minh, period: '2026-04', issue_date: '2026-04-05', elec_old: 40, elec_new: 50,
      rent: 1800000, adjust: 12345, adjust_note: 'Phụ thu' }),
  ] });
  const [i2, i3] = batch.ids;
  await both(902, 'PUT', `/api/invoices/${i1}`, inv({ note: 'Chỉ sửa ghi chú' }));
  await both(902, 'PUT', `/api/invoices/${i2}`, inv({ rent: 2700000, note: 'Tăng giá' }));
  await both(902, 'PUT', `/api/invoices/${i3}`, inv({ room_id: b02, tenant_id: lan, period: '2026-04',
    issue_date: '2026-04-05' }));

  // Thanh toán
  await both(902, 'POST', '/api/payments', { invoice_id: i1, date: today, amount: 0 });
  await both(902, 'POST', '/api/payments', { invoice_id: 999999, date: today, amount: 1 });
  const pay1 = (await ok(902, 'POST', '/api/payments', { invoice_id: i1, date: today, amount: 1000000,
    method: 'Tiền mặt', waive: 999999999 })).id;
  const pay2 = (await ok(902, 'POST', '/api/payments', { room_id: b02, tenant_id: minh, date: '2026-04-10',
    amount: '500000', method: 'Lạ' })).id;
  const pay3 = (await ok(null, 'POST', '/api/payments', { invoice_id: i2, date: today, amount: 700000,
    method: 'Chuyển khoản', waive: 1000 })).id;
  await both(901, 'POST', '/api/payments', { room_id: b02, date: today, amount: 1 });
  await both(902, 'PUT', `/api/payments/${pay3}`, { date: today, amount: 1 });
  await both(902, 'PUT', `/api/payments/${pay1}`, { date: today, amount: 1200000, method: 'Tiền mặt', note: 'sửa' });
  await both(null, 'PUT', `/api/payments/${pay2}`, { date: '2026-04-11', amount: 500000, method: '' });
  await both(902, 'DELETE', `/api/payments/${pay2}`);
  await both(902, 'GET', '/api/state');

  // Trả phòng
  await both(902, 'POST', `/api/tenants/${minh}/moveout`, { date: '2026-01-01' });
  await both(902, 'POST', `/api/tenants/${minh}/moveout`, { date: today, apply_deposit: 1500000, refund: 1000000 });
  await both(902, 'POST', `/api/tenants/${minh}/moveout`, { date: today, apply_deposit: 99999999 });
  await both(902, 'POST', `/api/tenants/${minh}/moveout`, { date: today, apply_deposit: 300000, refund: 200000,
    record_forfeit: 1, note: 'Làm hỏng cửa' });
  await both(902, 'POST', `/api/tenants/${minh}/moveout`, { date: today });
  await both(null, 'DELETE', `/api/tenants/${minh}`);
  await both(null, 'PUT', `/api/rooms/${b02}`, { code: 'B02', property_id: p1 });
  await both(null, 'PUT', `/api/properties/${p2}`, { active: false });

  // Xoá hoá đơn
  await both(902, 'DELETE', `/api/invoices/${i1}`);
  await both(null, 'DELETE', `/api/invoices/${i1}`);
  await both(null, 'DELETE', `/api/invoices/${i1}?keep_payments=1`);
  await both(null, 'DELETE', `/api/invoices/${i2}?with_payments=1`);
  await both(null, 'DELETE', `/api/invoices/${i3}`);

  // Thu chi
  await both(902, 'POST', '/api/transactions', { type: 'chi', content: 'Chung', date: today, amount: 1 });
  await both(902, 'POST', '/api/transactions', { type: 'x', content: 'a', date: today, amount: 1 });
  await both(902, 'POST', '/api/transactions', { type: 'chi', property_id: p2, content: '', date: today, amount: 1 });
  const tx1 = (await ok(902, 'POST', '/api/transactions', { type: 'chi', property_id: p2, content: 'Sửa ống nước',
    date: today, amount: '350000', category: '' })).id;
  const tx2 = (await ok(902, 'POST', '/api/transactions', { type: 'thu', room_id: a01, content: 'Bán ve chai',
    date: today, amount: 20000 })).id;
  const tx3 = (await ok(null, 'POST', '/api/transactions', { type: 'chi', content: 'Thuế', date: today, amount: 900000,
    category: 'Khác' })).id;
  await both(902, 'PUT', `/api/transactions/${tx3}`, { type: 'chi', content: 'Thuế', date: today, amount: 1 });
  await both(902, 'PUT', `/api/transactions/${tx1}`, { type: 'chi', property_id: p2, content: 'Sửa ống nước',
    date: today, amount: 400000 });
  await both(901, 'PUT', `/api/transactions/${tx2}`, { type: 'thu', content: 'x', date: today, amount: 1 });
  await both(null, 'PUT', `/api/transactions/${tx2}`, { type: 'thu', property_id: p2, content: 'Bán ve chai',
    date: today, amount: 25000 });
  await both(902, 'DELETE', `/api/transactions/${tx2}`);
  await both(null, 'DELETE', `/api/transactions/${tx2}`);

  // Nộp tiền
  const h1 = (await ok(902, 'POST', '/api/handovers', { amount: 500000, date: today, note: 'Tiền tháng' })).id;
  await both(null, 'POST', '/api/handovers', { amount: 1, date: today });
  await both(null, 'POST', '/api/handovers', { user_id: 999, amount: 1, date: today });
  const h2 = (await ok(null, 'POST', '/api/handovers', { user_id: 902, amount: 300000, date: today })).id;
  const h3 = (await ok(902, 'POST', '/api/handovers', { amount: 100000, date: today })).id;
  await both(902, 'POST', `/api/handovers/${h1}/confirm`);
  await both(null, 'POST', `/api/handovers/${h1}/confirm`);
  await both(null, 'POST', `/api/handovers/${h1}/confirm`);
  await both(902, 'DELETE', `/api/handovers/${h2}`);
  await both(901, 'DELETE', `/api/handovers/${h3}`);
  await both(902, 'DELETE', `/api/handovers/${h3}`);

  // Cài đặt chung
  await both(902, 'PUT', '/api/settings', { categories: ['A'] });
  await both(null, 'PUT', '/api/settings', { categories: [' Điện ', 'Điện', '', 'Nước'], alerts: { contract_days: 999 } });
  await both(null, 'PUT', '/api/settings', { categories: [] });
  await both(null, 'PUT', '/api/settings', {});

  // Nhật ký
  await both(902, 'GET', '/api/activity');
  await both(null, 'GET', '/api/activity?limit=5');
  st = await both(null, 'GET', '/api/activity?user=902&limit=3');
  await both(null, 'GET', `/api/activity?user=902&limit=3&before=${st.items.at(-1).id}`);
  await both(null, 'GET', '/api/activity?user=owner&limit=4');
  await both(null, 'GET', `/api/activity?property_id=${p2}&limit=1000`);
  await both(null, 'GET', '/api/activity?limit=0');

  // Linh tinh
  await both(null, 'GET', '/api/khong-co');
  await both(null, 'DELETE', '/api/rooms/abc');
  await both(null, 'GET', '/api/state');
  await both(901, 'GET', '/api/state');
  await both(902, 'GET', '/api/state');
}

for (const seed of [3, 11, 25]) {
  test(`chuỗi thao tác trên dữ liệu ngẫu nhiên ${seed}: JS giống Python`, async (t) => {
    const n = await runScenario(t, { op: 'random', seed });
    t.diagnostic(`${n} yêu cầu`);
  });
}

test('chuỗi thao tác trên dữ liệu thật (nếu có NHATRO_REAL_DB): JS giống Python',
  { skip: !process.env.NHATRO_REAL_DB }, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'nhatro-api-'));
    try {
      copyFileSync(process.env.NHATRO_REAL_DB, join(dir, 'real.db'));
      const n = await runScenario(t, { op: 'open', db: join(dir, 'real.db') });
      t.diagnostic(`${n} yêu cầu`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
