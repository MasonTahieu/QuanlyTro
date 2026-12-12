// Các trường thêm cho tờ khai tạm trú: giới tính, email, trạng thái/hạn tạm trú của người thuê;
// phường/xã, tỉnh/thành của nhà; số định danh chủ nhà (chỉ chủ nhà thấy, nằm ở config/private).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../app/static/js/backend/api.js';
import { fullAddress } from '../app/static/js/backend/settings.js';
import { MemoryStore, SeqIds } from './support/memory-store.js';

function setup() {
  const store = new MemoryStore();
  store.put('members', 'chu@x.vn', { id: 1, name: 'Chủ', email: 'chu@x.vn', role: 'owner', property_ids: [], active: true });
  const b = createBackend({ store, ids: new SeqIds(), clock: { today: () => '2026-12-12', minute: () => '2026-12-12T10:00' } });
  const OWNER = { owner: true, email: 'chu@x.vn' };
  const call = (m, p, body = null, who = OWNER) => b.handle(m, p, body, who);
  const ok = async (m, p, body = null, who = OWNER) => {
    const r = await call(m, p, body, who);
    assert.equal(r.status, 200, `${m} ${p}: ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const fail = async (m, p, body, pattern) => {
    const r = await call(m, p, body);
    assert.equal(r.status, 400, `${m} ${p} phải bị từ chối`);
    assert.match(r.body.error, pattern);
  };
  return { store, ok, fail, OWNER };
}

test('người thuê: giới tính, email, tạm trú; sửa bằng form cũ không làm mất', async () => {
  const { ok, fail } = setup();
  const pid = (await ok('POST', '/api/properties', { name: 'Nhà Một' })).id;
  const rid = (await ok('POST', '/api/rooms', { code: 'P01', property_id: pid, rent: 2000000 })).id;
  const base = { room_id: rid, name: 'Lan', start_date: '2026-12-01' };

  const tid = (await ok('POST', '/api/tenants', base)).id;
  let t = (await ok('GET', '/api/state')).tenants.find((x) => x.id === tid);
  assert.deepEqual([t.gender, t.email, t.residence_status, t.residence_date, t.residence_until], ['', '', '', null, null]);

  await ok('PUT', `/api/tenants/${tid}`, { ...base, gender: 'Nữ', email: 'lan@gmail.com',
    residence_status: 'registered', residence_date: '2026-12-05', residence_until: '2028-12-01' });
  // Form cũ (VD sửa số người của người thuê chính khi thêm người ở cùng) không gửi các trường mới.
  await ok('PUT', `/api/tenants/${tid}`, { ...base, occupants: 2 });
  t = (await ok('GET', '/api/state')).tenants.find((x) => x.id === tid);
  assert.deepEqual([t.gender, t.email, t.residence_status, t.residence_date, t.residence_until, t.occupants],
    ['Nữ', 'lan@gmail.com', 'registered', '2026-12-05', '2028-12-01', 2]);

  // Chuyển về "đã nộp hồ sơ" thì bỏ hạn tạm trú; "chưa đăng ký" thì bỏ cả ngày.
  await ok('PUT', `/api/tenants/${tid}`, { ...base, residence_status: 'submitted', residence_date: '2026-12-06',
    residence_until: '2028-12-01' });
  t = (await ok('GET', '/api/state')).tenants.find((x) => x.id === tid);
  assert.deepEqual([t.residence_date, t.residence_until], ['2026-12-06', null]);
  await ok('PUT', `/api/tenants/${tid}`, { ...base, residence_status: '', residence_date: '2026-12-06' });
  t = (await ok('GET', '/api/state')).tenants.find((x) => x.id === tid);
  assert.deepEqual([t.residence_status, t.residence_date], ['', null]);

  await fail('PUT', `/api/tenants/${tid}`, { ...base, gender: 'Khác' }, /Giới tính/);
  await fail('PUT', `/api/tenants/${tid}`, { ...base, email: 'lan@' }, /Email/);
  await fail('PUT', `/api/tenants/${tid}`, { ...base, residence_status: 'xong' }, /tạm trú/);
  await fail('PUT', `/api/tenants/${tid}`, { ...base, residence_status: 'registered', residence_date: '2026-12-05',
    residence_until: '2026-11-01' }, /Hạn tạm trú/);
});

test('nhà: địa chỉ 3 phần; số định danh chủ nhà chỉ chủ nhà thấy và có trong bản sao lưu', async () => {
  const { store, ok, fail, OWNER } = setup();
  const pid = (await ok('POST', '/api/properties', { name: 'Nhà Một', address: 'Số 18 ngõ 25', ward: 'Phường Hà Đông',
    province: 'Thành phố Hà Nội', owner: 'Nguyễn Văn A', owner_id_number: '001090000001' })).id;
  let p = (await ok('GET', '/api/state')).properties[0];
  assert.equal(fullAddress(p), 'Số 18 ngõ 25, Phường Hà Đông, Thành phố Hà Nội');
  assert.equal(p.owner_id_number, '001090000001');
  assert.equal(store.get('properties', pid).owner_id_number, undefined, 'không lưu trong tài liệu nhà');
  assert.deepEqual(store.config('private').owner_id_numbers, { [pid]: '001090000001' });

  // Sửa thông tin nhà mà không gửi số định danh: giữ nguyên.
  await ok('PUT', `/api/properties/${pid}`, { name: 'Nhà Một', address: 'Số 18 ngõ 25' });
  p = (await ok('GET', '/api/state')).properties[0];
  assert.equal(p.owner_id_number, '001090000001');
  assert.equal(p.ward, 'Phường Hà Đông');
  await fail('PUT', `/api/properties/${pid}`, { name: 'Nhà Một', owner_id_number: '12345' }, /12 chữ số/);

  // Người quản lý không thấy.
  await ok('POST', '/api/users', { name: 'Bình', email: 'binh@x.vn', property_ids: [pid] });
  const binh = store.get('members', 'binh@x.vn');
  const MANAGER = { user: binh, email: 'binh@x.vn' };
  const seen = (await ok('GET', '/api/state', null, MANAGER)).properties[0];
  assert.equal(seen.owner_id_number, undefined);

  // Sao lưu có số định danh; khôi phục bản cũ (chưa có phần này) thì giữ số đang có.
  const backup = (await ok('GET', '/api/backup')).backup;
  assert.deepEqual(backup.collections.config.private.owner_id_numbers, { [pid]: '001090000001' });
  const old = structuredClone(backup);
  delete old.collections.config.private;
  await ok('POST', '/api/restore', old);
  assert.equal((await ok('GET', '/api/state')).properties[0].owner_id_number, '001090000001');
  backup.collections.config.private.owner_id_numbers = { [pid]: '001090000009' };
  await ok('POST', '/api/restore', backup);
  assert.equal((await ok('GET', '/api/state', null, OWNER)).properties[0].owner_id_number, '001090000009');

  // Xoá số định danh.
  await ok('PUT', `/api/properties/${pid}`, { name: 'Nhà Một', owner_id_number: '' });
  assert.deepEqual(store.config('private').owner_id_numbers, {});
});
