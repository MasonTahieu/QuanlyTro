// Quản lý người dùng bằng email Google (thay cho tên đăng nhập + mật khẩu của app cũ).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../app/static/js/backend/api.js';
import { MemoryStore, SeqIds } from './support/memory-store.js';

function setup() {
  const store = new MemoryStore();
  store.put('properties', 1, { id: 1, name: 'Nhà Một', code: 'N1', settings: {}, active: true, sort: 1 });
  store.put('properties', 2, { id: 2, name: 'Nhà Hai', code: 'N2', settings: {}, active: true, sort: 2 });
  store.put('members', 'chu@x.vn', { id: 1, name: 'Chủ', email: 'chu@x.vn', role: 'owner', property_ids: [], active: true });
  const b = createBackend({ store, ids: new SeqIds({ users: 10 }), clock: { today: () => '2026-12-11', minute: () => '' } });
  const owner = { owner: true };
  return { store, call: (m, p, body, who = owner) => b.handle(m, p, body, who) };
}

test('thêm người quản lý: kiểm tra email, nhà được giao, cập nhật config/people', async () => {
  const { store, call } = setup();
  assert.equal((await call('POST', '/api/users', { name: '', email: 'a@b.vn', property_ids: [1] })).status, 400);
  assert.equal((await call('POST', '/api/users', { name: 'An', email: 'không-phải-email', property_ids: [1] })).body.error,
    'Email không hợp lệ, VD: ten@gmail.com.');
  assert.equal((await call('POST', '/api/users', { name: 'An', email: 'an@x.vn', property_ids: [99] })).status, 400);
  const r = await call('POST', '/api/users', { name: 'An', email: ' An@X.VN ', property_ids: ['2', 1, 1, 'x'] });
  assert.equal(r.status, 200);
  assert.equal(r.body.id, 11);
  const m = store.get('members', 'an@x.vn');
  assert.deepEqual([m.name, m.role, m.property_ids, m.active], ['An', 'manager', [1, 2], true]);
  assert.deepEqual(store.config('people').list, { 11: { name: 'An', property_ids: [1, 2], active: true } });
  assert.equal((await call('POST', '/api/users', { name: 'An 2', email: 'an@x.vn', property_ids: [1] })).status, 409);
  assert.equal((await call('POST', '/api/users', { name: 'X', email: 'chu@x.vn', property_ids: [1] })).status, 409);
});

test('đổi email chuyển tài liệu sang email mới; khoá; xoá khi chưa có lịch sử', async () => {
  const { store, call } = setup();
  await call('POST', '/api/users', { name: 'An', email: 'an@x.vn', property_ids: [1] });
  assert.equal((await call('PUT', '/api/users/11', { name: 'An', email: 'an.moi@x.vn', property_ids: [1] })).status, 200);
  assert.equal(store.get('members', 'an@x.vn'), null);
  assert.equal(store.get('members', 'an.moi@x.vn').id, 11);
  assert.equal((await call('PUT', '/api/users/11', { active: false })).status, 200);
  assert.equal(store.get('members', 'an.moi@x.vn').active, false);
  assert.equal(store.config('people').list[11].active, false);
  assert.equal((await call('PUT', '/api/users/1', { active: false })).status, 404, 'không sửa chủ nhà qua đây');
  assert.equal((await call('DELETE', '/api/users/11')).status, 200);
  assert.deepEqual(store.config('people').list, {});
  assert.equal((await call('DELETE', '/api/users/11')).status, 404);
});

test('không xoá được người đã thu tiền; người quản lý không dùng được chức năng này', async () => {
  const { store, call } = setup();
  await call('POST', '/api/users', { name: 'An', email: 'an@x.vn', property_ids: [1] });
  const an = { owner: false, user: store.get('members', 'an@x.vn') };
  assert.equal((await call('POST', '/api/users', { name: 'B', email: 'b@x.vn', property_ids: [1] }, an)).status, 403);
  assert.equal((await call('POST', '/api/handovers', { amount: 1000, date: '2026-12-11' }, an)).status, 200);
  const r = await call('DELETE', '/api/users/11');
  assert.equal(r.status, 409);
  assert.match(r.body.error, /khoá tài khoản/);
});

test('xoá nhà bỏ nhà đó khỏi người quản lý và config/people; đếm lại số nhà', async () => {
  const { store, call } = setup();
  await call('POST', '/api/users', { name: 'An', email: 'an@x.vn', property_ids: [1, 2] });
  assert.equal((await call('DELETE', '/api/properties/2')).status, 200);
  assert.deepEqual(store.get('members', 'an@x.vn').property_ids, [1]);
  assert.deepEqual(store.config('people').list[11].property_ids, [1]);
  assert.equal(store.config('summary').property_count, 1);
});

test('chưa đăng nhập thì bị từ chối', async () => {
  const { call } = setup();
  const r = await call('GET', '/api/state', null, null);
  assert.equal(r.status, 401);
});
