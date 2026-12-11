// So từng hàm kiểm tra dữ liệu, làm tròn, định dạng của bản JS với app/logic.py trên nhiều đầu vào khó.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from '../app/static/js/backend/logic.js';

const EVAL = fileURLToPath(new URL('./py/func_eval.py', import.meta.url));

const JS = {
  text: (a) => L.text(...a),
  integer: (a) => L.integer(a[0], a[1], { ...a[2], def: a[2].default ?? null }),
  real: (a) => L.real(a[0], a[1], a[2]),
  date_str: (a) => L.dateStr(a[0], a[1], a[2]),
  period_str: (a) => L.periodStr(...a),
  fmt_num: (a) => L.fmtNum(...a),
  fmt_money: (a) => L.fmtMoney(...a),
  apply_rounding: (a) => L.applyRounding(...a),
  calc_invoice: (a) => L.calcInvoice(...a),
  normalize_fees: (a) => L.normalizeFees(...a),
  check_readings: (a) => L.checkReadings(...a) ?? null,
};

const numbers = [null, '', '  ', 0, 1, -1, 0.5, 1.5, 2.5, -0.5, -1.5, 1234.4999, '12', ' 12.5 ', '1e3', '1_000',
  '1,000', 'abc', '12abc', 'inf', 'nan', '-Infinity', true, false, 1e11, 1e11 + 1, -1e11 - 1, 99999999999.6,
  [1], { a: 1 }, '.5', '5.', '+7', '0x10', 123.4565, 0.0005, 1.0625, 2.675, 100.0005, 3500.5];
const cases = [];
for (const v of numbers) {
  cases.push(['integer', [v, 'số tiền', {}]]);
  cases.push(['integer', [v, 'số tiền', { required: true, minimum: 1 }]]);
  cases.push(['integer', [v, 'tiền cọc', { minimum: 1000, default: 0 }]]);
  cases.push(['real', [v, 'chỉ số', { minimum: 0 }]]);
  if (typeof v !== 'object' || v === null) cases.push(['text', [v, 5]]); // giao diện chỉ gửi chuỗi/số
}
for (const v of [null, '', '2026-12-01', '2026-02-29', '2024-02-29', '2026-13-01', '2026-12-32', ' 2026-12-01 ',
  '2026-12-01T10:00', '2026-1-01', 'abc', 0, '0000-01-01', '2026-04-31']) {
  cases.push(['date_str', [v, 'ngày', {}]]);
  cases.push(['date_str', [v, 'ngày', { required: true }]]);
}
for (const v of [null, '', '2026-12', '2026-00', '2026-13', '2026-1', ' 2026-07 ', '202612', 0, 'abcd-ef']) {
  cases.push(['period_str', [v]]);
}
for (const v of [null, 0, 1, 2.5, 120.0, 0.1, 1234567.25, 0.00001234, 100.123, -3.5, 1e21, 123456.7]) {
  cases.push(['fmt_num', [v]]);
}
for (const v of [0, 1, 999, 1000, 1234567, -1234567, 12.9, -12.9, 100000000000]) cases.push(['fmt_money', [v]]);
for (const mode of ['none', 'down1000', 'up1000', 'nearest1000', 'xyz']) {
  for (const v of [0, 1, 499, 500, 1500, 2500, -1, -500, -1500, 1234567, -1234567]) cases.push(['apply_rounding', [v, mode]]);
}
const inv = (o) => ({ elec_old: 10, elec_new: 25.5, elec_price: 3500, water_old: 1.2, water_new: 4.9, water_price: 15000,
  rent: 2000000, fees: [{ name: 'Rác', amount: 20000 }], adjust: 0, ...o });
for (const o of [{}, { elec_old: null }, { water_new: null }, { adjust: -2100000 }, { elec_new: 10.333, elec_price: 3333 },
  { water_old: 0.1, water_new: 0.3, water_price: 25000 }, { fees: [] }, { rent: 0, fees: [{ name: 'a', amount: 1.9 }] }]) {
  for (const mode of ['none', 'down1000', 'up1000', 'nearest1000']) cases.push(['calc_invoice', [inv(o), mode]]);
}
for (const fees of [null, [], 'x', [{ name: 'Rác', amount: '20000' }], [{ name: '', amount: 0 }], [{ name: '', amount: 5 }],
  [{ name: ' Net ', amount: null, detail: 'x' }], [1], Array.from({ length: 31 }, () => ({ name: 'a', amount: 1 }))]) {
  cases.push(['normalize_fees', [fees]]);
}
for (const [o, n] of [[1, 2], [2, 1], [null, 1], [1.5, 1.25], [100, 99.999]]) cases.push(['check_readings', [o, n, 'điện phòng P01']]);

test('các hàm kiểm tra, làm tròn, định dạng giống bản Python', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nhatro-func-'));
  try {
    writeFileSync(join(dir, 'in.json'), JSON.stringify(cases));
    execFileSync('python3', ['-I', EVAL, join(dir, 'in.json'), join(dir, 'out.json')], { stdio: ['ignore', 'ignore', 'inherit'] });
    const py = JSON.parse(readFileSync(join(dir, 'out.json'), 'utf8'));
    cases.forEach(([name, args], i) => {
      let js;
      try {
        js = { ok: JS[name](structuredClone(args)) };
      } catch (e) {
        if (!(e instanceof L.ApiError)) throw e;
        js = { err: [e.status, e.message] };
      }
      assert.deepStrictEqual(JSON.parse(JSON.stringify(js)), py[i], `${name}(${JSON.stringify(args)})`);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
