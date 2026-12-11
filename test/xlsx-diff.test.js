// Xuất Excel bản JS phải ra đúng các sheet như bản Python (app/xlsx_export.py), và file zip đọc được.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheets, buildWorkbook } from '../app/static/js/backend/xlsx.js';

const DUMP = fileURLToPath(new URL('./py/xlsx_dump.py', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'nhatro-xlsx-'));
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
const NOW = /(Ngày xuất file<\/t><\/is><\/c><c r="B\d+" t="inlineStr" s="0"><is><t xml:space="preserve">)[^<]*/;

function python(seed, only) {
  const out = join(dir, `x${seed}-${only || 0}.json`);
  execFileSync('python3', ['-I', DUMP, String(seed), out, ...(only ? [String(only)] : [])], { stdio: ['ignore', 'ignore', 'inherit'] });
  return JSON.parse(readFileSync(out, 'utf8'));
}

for (const [seed, only] of [[3, 0], [11, 0], [25, 0], [11, 1], [7, 0], [19, 0]]) {
  test(`các sheet giống bản Python (hạt giống ${seed}${only ? `, chỉ nhà ${only}` : ''})`, () => {
    const py = python(seed, only);
    const js = buildSheets(py.state, '01/01/2026 00:00');
    assert.deepEqual(js.map((s) => s.name), py.sheets.map((s) => s.name));
    js.forEach((s, i) => {
      assert.equal(s.xml().replace(NOW, '$1X'), py.sheets[i].xml.replace(NOW, '$1X'), `sheet ${s.name}`);
    });
  });
}

test('file .xlsx là zip hợp lệ, Python đọc được', () => {
  const py = python(11, 0);
  const bytes = buildWorkbook(py.state, '01/01/2026 00:00');
  const file = join(dir, 'out.xlsx');
  writeFileSync(file, bytes);
  const res = execFileSync('python3', ['-I', '-c', `
import sys, zipfile, xml.dom.minidom
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
for n in z.namelist():
    xml.dom.minidom.parseString(z.read(n))
print(len(z.namelist()))
`, file]).toString().trim();
  assert.ok(Number(res) >= 10);
});
