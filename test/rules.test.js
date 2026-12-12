// Kiểm tra luật bảo mật Firestore (firestore.rules) cho từng vai:
// người lạ, chủ nhà, người quản lý nhà 1 (Anh), người quản lý nhà 2 (Bình), tài khoản đã bị khoá.
// Chạy trên trình giả lập với dữ liệu giả: npm test
import { describe, test, before, beforeEach, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, query, where, getDocs,
  serverTimestamp, Timestamp, setLogLevel,
} from 'firebase/firestore';

// Các lần bị chặn là cố ý; tắt log cảnh báo của thư viện cho dễ đọc kết quả.
setLogLevel('silent');

const OWNER = 'chu@nha.test';
const ANH = 'anh@nha.test'; // quản lý nhà 1, mã 11
const BINH = 'binh@nha.test'; // quản lý nhà 2, mã 12
const CU = 'cu@nha.test'; // quản lý nhà 1 đã bị khoá, mã 13

const T0 = Timestamp.fromDate(new Date('2026-12-01T00:00:00Z'));
const stamp = () => ({ updated_at: serverTimestamp() });

let env;
const db = {};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-nhatro',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  const as = (uid, email, verified = true) =>
    env.authenticatedContext(uid, { email, email_verified: verified }).firestore();
  db.stranger = env.unauthenticatedContext().firestore();
  db.outsider = as('u-la', 'la@nha.test');
  db.unverified = as('u-anh-2', ANH, false);
  db.owner = as('u-chu', OWNER);
  db.anh = as('u-anh', ANH);
  db.binh = as('u-binh', BINH);
  db.cu = as('u-cu', CU);
});

after(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    const put = (path, data) => setDoc(doc(f, path), data);
    await Promise.all([
      put(`members/${OWNER}`, { id: 1, name: 'Chủ nhà', role: 'owner', property_ids: [], active: true }),
      put(`members/${ANH}`, { id: 11, name: 'Anh', role: 'manager', property_ids: [1], active: true }),
      put(`members/${BINH}`, { id: 12, name: 'Bình', role: 'manager', property_ids: [2], active: true }),
      put(`members/${CU}`, { id: 13, name: 'Cũ', role: 'manager', property_ids: [1], active: false }),
      put('config/settings', { categories: ['Khác'] }),
      put('config/people', { 11: 'Anh', 12: 'Bình' }),
      put('config/private', { owner_id_numbers: { 1: '001090000001' } }),
      put('properties/1', { id: 1, name: 'Nhà 1', updated_at: T0 }),
      put('properties/2', { id: 2, name: 'Nhà 2', updated_at: T0 }),
      put('rooms/101', { id: 101, property_id: 1, code: 'P01', updated_at: T0 }),
      put('rooms/102', { id: 102, property_id: 1, code: 'P02', updated_at: T0 }),
      put('rooms/201', { id: 201, property_id: 2, code: 'P01', updated_at: T0 }),
      put('tenants/1001', { id: 1001, property_id: 1, room_id: 101, name: 'Khách 1', updated_at: T0 }),
      put('tenants/1002', { id: 1002, property_id: 1, room_id: 102, name: 'Khách 2', updated_at: T0 }),
      put('tenants/2001', { id: 2001, property_id: 2, room_id: 201, name: 'Khách 3', updated_at: T0 }),
      put('invoices/5001', { id: 5001, property_id: 1, room_id: 101, tenant_id: 1001, total: 1000000,
        created_by: null, updated_at: T0 }),
      put('invoices/6001', { id: 6001, property_id: 2, room_id: 201, tenant_id: 2001, total: 900000,
        created_by: 12, updated_at: T0 }),
      put('payments/7001', { id: 7001, property_id: 1, room_id: 101, tenant_id: 1001, invoice_id: 5001,
        amount: 500000, created_by: 11, updated_at: T0 }),
      put('payments/7002', { id: 7002, property_id: 1, room_id: 101, tenant_id: 1001, invoice_id: 5001,
        amount: 300000, created_by: null, updated_at: T0 }),
      put('payments/8001', { id: 8001, property_id: 2, room_id: 201, tenant_id: 2001, invoice_id: 6001,
        amount: 900000, created_by: 12, updated_at: T0 }),
      put('transactions/9001', { id: 9001, property_id: 1, type: 'chi', amount: 50000, created_by: 11,
        updated_at: T0 }),
      put('transactions/9002', { id: 9002, property_id: 1, type: 'chi', amount: 70000, created_by: null,
        updated_at: T0 }),
      put('transactions/9003', { id: 9003, property_id: null, type: 'chi', amount: 90000, created_by: null,
        updated_at: T0 }),
      put('readings/101_2026-12', { property_id: 1, room_id: 101, period: '2026-12', elec_new: '120',
        updated_by: 11, updated_at: T0 }),
      put('readings/201_2026-12', { property_id: 2, room_id: 201, period: '2026-12', elec_new: '80',
        updated_by: 12, updated_at: T0 }),
      put('handovers/3001', { id: 3001, user_id: 11, amount: 200000, status: 'pending', updated_at: T0 }),
      put('handovers/3002', { id: 3002, user_id: 11, amount: 100000, status: 'confirmed', updated_at: T0 }),
      put('handovers/3003', { id: 3003, user_id: 12, amount: 150000, status: 'pending', updated_at: T0 }),
      put('activity/4001', { id: 4001, at: T0, user_id: null, action: 'them', summary: 'Thêm phòng' }),
    ]);
  });
});

const read = (who, path) => getDoc(doc(db[who], path));

describe('người ngoài không đọc ghi được gì', () => {
  test('chưa đăng nhập', async () => {
    await assertFails(read('stranger', 'invoices/5001'));
    await assertFails(read('stranger', 'config/settings'));
    await assertFails(setDoc(doc(db.stranger, 'rooms/999'), { id: 999, property_id: 1, ...stamp() }));
  });

  test('đăng nhập Google nhưng chưa được thêm vào app', async () => {
    await assertFails(read('outsider', 'rooms/101'));
    await assertFails(read('outsider', 'config/people'));
    await assertFails(read('outsider', 'members/la@nha.test'));
    await assertFails(setDoc(doc(db.outsider, 'tenants/1009'),
      { id: 1009, property_id: 1, room_id: 101, name: 'X', ...stamp() }));
  });

  test('email chưa xác minh', async () => {
    await assertFails(read('unverified', 'rooms/101'));
  });

  test('tài khoản đã bị khoá', async () => {
    await assertFails(read('cu', 'rooms/101'));
    await assertFails(setDoc(doc(db.cu, 'tenants/1009'),
      { id: 1009, property_id: 1, room_id: 101, name: 'X', ...stamp() }));
  });
});

describe('chủ nhà', () => {
  test('xem được mọi thứ', async () => {
    for (const path of ['invoices/6001', 'transactions/9003', 'activity/4001', `members/${ANH}`,
      'handovers/3003', 'readings/201_2026-12', 'properties/2', 'config/settings']) {
      await assertSucceeds(read('owner', path));
    }
    await assertSucceeds(getDocs(collection(db.owner, 'payments')));
  });

  test('thêm phòng, ghi khoản chung, sửa cài đặt, thêm người dùng', async () => {
    await assertSucceeds(setDoc(doc(db.owner, 'rooms/202'), { id: 202, property_id: 2, code: 'P02', ...stamp() }));
    await assertSucceeds(setDoc(doc(db.owner, 'transactions/9100'),
      { id: 9100, property_id: null, type: 'chi', amount: 10000, created_by: null, ...stamp() }));
    await assertSucceeds(setDoc(doc(db.owner, 'config/settings'), { categories: ['Khác', 'Sửa chữa'] }));
    await assertSucceeds(read('owner', 'config/private'));
    await assertSucceeds(setDoc(doc(db.owner, 'config/private'), { owner_id_numbers: { 1: '001090000002' } }));
    await assertSucceeds(setDoc(doc(db.owner, 'members/moi@nha.test'),
      { id: 14, name: 'Mới', role: 'manager', property_ids: [2], active: true }));
  });

  test('đánh dấu xoá hoá đơn và xác nhận lần nộp tiền', async () => {
    await assertSucceeds(updateDoc(doc(db.owner, 'invoices/5001'), { deleted: true, ...stamp() }));
    await assertSucceeds(updateDoc(doc(db.owner, 'handovers/3001'), { status: 'confirmed', ...stamp() }));
  });

  test('ghi được tên người quản lý vào created_by (khôi phục từ bản sao lưu)', async () => {
    await assertSucceeds(setDoc(doc(db.owner, 'payments/7100'),
      { id: 7100, property_id: 1, room_id: 101, amount: 1000, created_by: 11, ...stamp() }));
    await assertSucceeds(setDoc(doc(db.owner, 'handovers/3100'),
      { id: 3100, user_id: 11, amount: 1000, status: 'pending', ...stamp() }));
  });

  test('phải dùng giờ máy chủ', async () => {
    await assertFails(updateDoc(doc(db.owner, 'rooms/101'), { code: 'P1', updated_at: T0 }));
  });

  test('không xoá hẳn tài liệu', async () => {
    await assertFails(deleteDoc(doc(db.owner, 'invoices/5001')));
  });

  test('mã tài liệu phải khớp với id', async () => {
    await assertFails(setDoc(doc(db.owner, 'rooms/300'), { id: 301, property_id: 1, ...stamp() }));
  });
});

describe('người quản lý nhà 1', () => {
  test('xem được dữ liệu nhà 1', async () => {
    for (const path of ['rooms/101', 'tenants/1001', 'invoices/5001', 'payments/7001', 'payments/7002',
      'transactions/9001', 'readings/101_2026-12', 'properties/1', 'config/settings', 'config/people',
      `members/${ANH}`, 'handovers/3001']) {
      await assertSucceeds(read('anh', path));
    }
  });

  test('không xem, không ghi được số định danh của chủ nhà (config/private)', async () => {
    await assertFails(read('anh', 'config/private'));
    await assertFails(setDoc(doc(db.anh, 'config/private'), { owner_id_numbers: {} }));
  });

  test('xem được tài liệu chưa có của nhà mình (để kiểm tra tồn tại)', async () => {
    await assertSucceeds(read('anh', 'readings/102_2027-01'));
  });

  test('không xem được nhà 2, khoản chung, nhật ký, tài khoản người khác', async () => {
    for (const path of ['rooms/201', 'tenants/2001', 'invoices/6001', 'payments/8001', 'transactions/9003',
      'readings/201_2026-12', 'properties/2', `members/${BINH}`, 'activity/4001', 'handovers/3003']) {
      await assertFails(read('anh', path));
    }
  });

  test('truy vấn phải giới hạn trong nhà được giao', async () => {
    await assertSucceeds(getDocs(query(collection(db.anh, 'invoices'), where('property_id', 'in', [1]))));
    await assertSucceeds(getDocs(query(collection(db.anh, 'payments'), where('property_id', 'in', [1]),
      where('updated_at', '>', T0))));
    await assertFails(getDocs(collection(db.anh, 'invoices')));
    await assertFails(getDocs(query(collection(db.anh, 'invoices'), where('property_id', 'in', [1, 2]))));
    await assertSucceeds(getDocs(query(collection(db.anh, 'handovers'), where('user_id', '==', 11))));
    await assertFails(getDocs(collection(db.anh, 'handovers')));
  });

  test('không thêm sửa phòng, nhà, cài đặt, quyền của mình', async () => {
    await assertFails(setDoc(doc(db.anh, 'rooms/103'), { id: 103, property_id: 1, code: 'P03', ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'rooms/101'), { code: 'P1', ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'properties/1'), { name: 'Nhà A', ...stamp() }));
    await assertFails(setDoc(doc(db.anh, 'config/settings'), { categories: [] }));
    await assertFails(updateDoc(doc(db.anh, `members/${ANH}`), { role: 'owner' }));
    await assertFails(updateDoc(doc(db.anh, `members/${ANH}`), { property_ids: [1, 2] }));
  });

  test('thêm, sửa người thuê nhà 1', async () => {
    await assertSucceeds(setDoc(doc(db.anh, 'tenants/1003'),
      { id: 1003, property_id: 1, room_id: 102, name: 'Khách mới', ...stamp() }));
    await assertSucceeds(updateDoc(doc(db.anh, 'tenants/1001'), { name: 'Khách 1 (sửa)', ...stamp() }));
  });

  test('không thêm người thuê nhà 2, không chuyển sang nhà 2, không xoá', async () => {
    await assertFails(setDoc(doc(db.anh, 'tenants/2002'),
      { id: 2002, property_id: 2, room_id: 201, name: 'X', ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'tenants/1001'), { property_id: 2, room_id: 201, ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'tenants/1001'), { deleted: true, ...stamp() }));
  });

  test('lập và sửa hoá đơn nhà 1 bằng tên mình', async () => {
    await assertSucceeds(setDoc(doc(db.anh, 'invoices/5002'),
      { id: 5002, property_id: 1, room_id: 102, tenant_id: 1002, total: 800000, created_by: 11, ...stamp() }));
    await assertSucceeds(updateDoc(doc(db.anh, 'invoices/5001'), { total: 900000, ...stamp() }));
  });

  test('không lập hoá đơn giả tên hay cho nhà 2, không xoá', async () => {
    const inv = { property_id: 1, room_id: 102, total: 1, ...stamp() };
    await assertFails(setDoc(doc(db.anh, 'invoices/5003'), { id: 5003, ...inv, created_by: null }));
    await assertFails(setDoc(doc(db.anh, 'invoices/5004'), { id: 5004, ...inv, created_by: 12 }));
    await assertFails(setDoc(doc(db.anh, 'invoices/6002'), { id: 6002, ...inv, property_id: 2, created_by: 11 }));
    await assertFails(updateDoc(doc(db.anh, 'invoices/5001'), { created_by: 11, ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'invoices/5001'), { deleted: true, ...stamp() }));
  });

  test('thu tiền và sửa khoản thu của mình', async () => {
    await assertSucceeds(setDoc(doc(db.anh, 'payments/7003'),
      { id: 7003, property_id: 1, room_id: 102, tenant_id: 1002, amount: 100000, created_by: 11, ...stamp() }));
    await assertSucceeds(updateDoc(doc(db.anh, 'payments/7001'), { amount: 450000, ...stamp() }));
  });

  test('không sửa khoản thu của người khác, chỉ được gắn lại phòng theo hoá đơn', async () => {
    await assertFails(updateDoc(doc(db.anh, 'payments/7002'), { amount: 1, ...stamp() }));
    await assertSucceeds(updateDoc(doc(db.anh, 'payments/7002'), { room_id: 102, tenant_id: 1002, ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'payments/7001'), { deleted: true, ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'payments/7001'), { created_by: null, ...stamp() }));
  });

  test('ghi thu chi nhà 1 và sửa khoản của mình', async () => {
    await assertSucceeds(setDoc(doc(db.anh, 'transactions/9004'),
      { id: 9004, property_id: 1, type: 'thu', amount: 20000, created_by: 11, ...stamp() }));
    await assertSucceeds(updateDoc(doc(db.anh, 'transactions/9001'), { amount: 60000, ...stamp() }));
  });

  test('không ghi khoản chung, không sửa khoản của người khác, không chuyển sang nhà 2', async () => {
    await assertFails(setDoc(doc(db.anh, 'transactions/9005'),
      { id: 9005, property_id: null, type: 'chi', amount: 1, created_by: 11, ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'transactions/9002'), { amount: 1, ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'transactions/9001'), { property_id: 2, ...stamp() }));
  });

  test('ghi và bỏ chỉ số điện nước nhà 1', async () => {
    await assertSucceeds(setDoc(doc(db.anh, 'readings/102_2026-12'),
      { property_id: 1, room_id: 102, period: '2026-12', elec_new: '55', updated_by: 11, ...stamp() }));
    await assertSucceeds(updateDoc(doc(db.anh, 'readings/101_2026-12'), { deleted: true, ...stamp() }));
  });

  test('chỉ số điện nước sai mã, giả tên hoặc của nhà 2 bị chặn', async () => {
    const r = { property_id: 1, room_id: 102, period: '2027-01', elec_new: '1', ...stamp() };
    await assertFails(setDoc(doc(db.anh, 'readings/abc'), { ...r, updated_by: 11 }));
    await assertFails(setDoc(doc(db.anh, 'readings/102_2027-01'), { ...r, updated_by: null }));
    await assertFails(updateDoc(doc(db.anh, 'readings/201_2026-12'), { elec_new: '81', ...stamp() }));
  });

  test('báo nộp tiền và huỷ lần chưa được xác nhận', async () => {
    await assertSucceeds(setDoc(doc(db.anh, 'handovers/3004'),
      { id: 3004, user_id: 11, amount: 50000, status: 'pending', ...stamp() }));
    await assertSucceeds(updateDoc(doc(db.anh, 'handovers/3001'), { deleted: true, ...stamp() }));
  });

  test('không nộp thay người khác, không tự xác nhận, không huỷ lần đã xác nhận', async () => {
    await assertFails(setDoc(doc(db.anh, 'handovers/3005'),
      { id: 3005, user_id: 12, amount: 1, status: 'pending', ...stamp() }));
    await assertFails(setDoc(doc(db.anh, 'handovers/3006'),
      { id: 3006, user_id: 11, amount: 1, status: 'confirmed', ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'handovers/3001'), { status: 'confirmed', ...stamp() }));
    await assertFails(updateDoc(doc(db.anh, 'handovers/3002'), { deleted: true, ...stamp() }));
  });

  test('ghi nhật ký đúng tên mình và đúng giờ, không sửa được', async () => {
    await assertSucceeds(setDoc(doc(db.anh, 'activity/4002'),
      { id: 4002, at: serverTimestamp(), user_id: 11, action: 'thu', summary: 'Thu tiền' }));
    await assertFails(setDoc(doc(db.anh, 'activity/4003'),
      { id: 4003, at: serverTimestamp(), user_id: null, action: 'thu', summary: 'Giả chủ nhà' }));
    await assertFails(setDoc(doc(db.anh, 'activity/4004'),
      { id: 4004, at: T0, user_id: 11, action: 'thu', summary: 'Lùi giờ' }));
    await assertFails(updateDoc(doc(db.anh, 'activity/4001'), { summary: 'Sửa' }));
  });

  test('tự cập nhật lần đăng nhập cuối', async () => {
    await assertSucceeds(updateDoc(doc(db.anh, `members/${ANH}`), { last_login: serverTimestamp() }));
  });
});

describe('người quản lý nhà 2', () => {
  test('chỉ thấy nhà 2', async () => {
    await assertSucceeds(read('binh', 'invoices/6001'));
    await assertFails(read('binh', 'invoices/5001'));
    await assertSucceeds(getDocs(query(collection(db.binh, 'rooms'), where('property_id', 'in', [2]))));
  });
});
