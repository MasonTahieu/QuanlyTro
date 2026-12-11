// So sánh chéo: computeState bản JavaScript phải cho kết quả giống hệt compute_state bản Python
// (app/logic.py) trên cùng dữ liệu: 40 bộ dữ liệu ngẫu nhiên, và dữ liệu thật nếu đặt biến môi trường
// NHATRO_REAL_DB=đường-dẫn (chỉ đọc, chép sang thư mục tạm trước khi dùng).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeState } from '../app/static/js/backend/logic.js';

const DUMP = fileURLToPath(new URL('./py/state_dump.py', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'nhatro-diff-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

function pythonDump(args) {
  const out = join(dir, `dump-${Math.random().toString(36).slice(2)}.json`);
  execFileSync('python3', ['-I', DUMP, ...args, '--out', out], { stdio: ['ignore', 'ignore', 'inherit'] });
  return JSON.parse(readFileSync(out, 'utf8'));
}

// JSON hoá cả hai phía để 12.0 (Python) và 12 (JS) được coi là một.
const norm = (x) => JSON.parse(JSON.stringify(x));

function compare(dump, label) {
  const js = computeState(structuredClone(dump.rows));
  for (const key of ['rooms', 'tenants', 'invoices', 'payments', 'transactions']) {
    assert.deepStrictEqual(norm(js[key]), norm(dump.state[key]), `${label}: khác nhau ở ${key}`);
  }
}

test('40 bộ dữ liệu ngẫu nhiên cho kết quả giống bản Python', () => {
  for (let seed = 1; seed <= 40; seed++) compare(pythonDump(['--random', String(seed)]), `hạt giống ${seed}`);
});

test('dữ liệu thật (nếu có NHATRO_REAL_DB) cho kết quả giống bản Python', { skip: !process.env.NHATRO_REAL_DB }, () => {
  const copy = join(dir, 'real.db');
  copyFileSync(process.env.NHATRO_REAL_DB, copy);
  compare(pythonDump(['--db', copy]), 'dữ liệu thật');
});
