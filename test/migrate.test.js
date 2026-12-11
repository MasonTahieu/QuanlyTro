// Chuyển dữ liệu từ app cũ: file SQLite -> file sao lưu JSON -> khôi phục vào app mới.
// Sau khi khôi phục, công nợ, hoá đơn, thu chi phải giống hệt app cũ tính (app/logic.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createBackend } from '../app/static/js/backend/api.js';
import { toBackup } from '../scripts/export-sqlite.mjs';
import { MemoryStore, SeqIds } from './support/memory-store.js';

const DRIVER = fileURLToPath(new URL('./py/api_driver.py', import.meta.url));
const STATE = fileURLToPath(new URL('./py/state_dump.py', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'nhatro-mig-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

function driver(msgs) {
  const proc = spawn('python3', ['-I', DRIVER], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: proc.stdout });
  const out = [];
  lines.on('line', (l) => out.push(JSON.parse(l)));
  for (const m of msgs) proc.stdin.write(JSON.stringify(m) + '\n');
  proc.stdin.end();
  return new Promise((ok) => lines.on('close', () => ok(out)));
}

const norm = (x) => JSON.parse(JSON.stringify(x));
const KEYS = ['id', 'room_id', 'tenant_id', 'total', 'paid', 'remaining', 'prev_debt', 'due', 'status', 'allocs', 'balance',
  'billed', 'amount', 'unapplied', 'date', 'period', 'type', 'property_id', 'code', 'tenant_ids', 'orphan_balance'];
// Chỉ so các trường app cũ cũng có (app mới có thêm property_id ở vài bảng).
const pick = (rows, like) => rows.map((r, i) => Object.fromEntries(KEYS.filter((k) => k in (like[i] || {})).map((k) => [k, r[k]])));

async function check(dbPath, label) {
  const [, dump] = await driver([{ op: 'open', db: dbPath }, { op: 'dump' }]);
  const backup = JSON.parse(JSON.stringify(await toBackup(dump, new Date('2026-12-11T10:00:00'))));
  // App mới, trống, chỉ có tài khoản chủ nhà.
  const store = new MemoryStore();
  store.put('members', 'chu@x.vn', { id: 1, name: 'Chủ', email: 'chu@x.vn', role: 'owner', property_ids: [], active: true });
  const b = createBackend({ store, ids: new SeqIds(), clock: { today: () => '2026-12-11', minute: () => '2026-12-11T10:00' } });
  const owner = { owner: true, email: 'chu@x.vn' };
  const r = await b.handle('POST', '/api/restore', backup, owner);
  assert.equal(r.status, 200, `${label}: ${JSON.stringify(r.body)}`);
  const js = norm((await b.handle('GET', '/api/state', null, owner)).body);
  const out = join(dir, `s-${Math.random().toString(36).slice(2)}.json`);
  execFileSync('python3', ['-I', STATE, '--db', dbPath, '--out', out]);
  const py = JSON.parse(readFileSync(out, 'utf8')).state;
  for (const col of ['rooms', 'tenants', 'invoices', 'payments', 'transactions']) {
    const want = norm(py[col]);
    assert.equal(js[col].length, want.length, `${label}: số ${col}`);
    assert.deepStrictEqual(pick(js[col], want), pick(want, want), `${label}: ${col}`);
  }
  assert.ok(store.get('members', 'chu@x.vn'), 'vẫn giữ tài khoản chủ nhà');
}

for (const seed of [3, 11, 25]) {
  test(`dữ liệu ngẫu nhiên ${seed}: chuyển sang app mới không lệch đồng nào`, async () => {
    // Ghi dữ liệu ngẫu nhiên ra file .db để đi đúng đường của script.
    const db = join(dir, `r${seed}.db`);
    execFileSync('python3', ['-I', '-c', `
import sys; sys.path.insert(0, sys.argv[2]); import state_dump; state_dump.make_random(sys.argv[1], int(sys.argv[3]))`,
    db, fileURLToPath(new URL('./py', import.meta.url)), String(seed)]);
    await check(db, `hạt giống ${seed}`);
  });
}

test('dữ liệu thật (nếu có NHATRO_REAL_DB): chuyển sang app mới không lệch đồng nào',
  { skip: !process.env.NHATRO_REAL_DB }, async () => {
    const copy = join(dir, 'real.db');
    copyFileSync(process.env.NHATRO_REAL_DB, copy);
    await check(copy, 'dữ liệu thật');
  });
