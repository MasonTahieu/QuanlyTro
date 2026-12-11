// Nạp dữ liệu giả vào trình giả lập Firestore đang chạy, để thử giao diện trên máy.
// Dữ liệu ngẫu nhiên do test/py/state_dump.py tạo; không dùng dữ liệu thật.
//   node scripts/seed-emulator.mjs [hạt_giống | empty]
// 'empty': chỉ có tài khoản chủ nhà, chưa có nhà nào (giống app thật lúc mới tạo).
// Đăng nhập thử trong trình duyệt (bảng điều khiển): nhatroTest.signIn('chu@nha.test') hoặc 'an@nha.test'.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, Timestamp, setLogLevel } from 'firebase/firestore';
import { fromPythonDump } from '../test/support/memory-store.js';

setLogLevel('silent');
const empty = process.argv[2] === 'empty';
const seed = empty ? 3 : Number(process.argv[2] || 3);

function pythonDump() {
  const proc = spawn('python3', ['-I', fileURLToPath(new URL('../test/py/api_driver.py', import.meta.url))], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: proc.stdout });
  const replies = [];
  lines.on('line', (l) => replies.push(JSON.parse(l)));
  for (const msg of [{ op: 'random', seed }, { op: 'dump' }]) proc.stdin.write(JSON.stringify(msg) + '\n');
  proc.stdin.end();
  return new Promise((resolve) => lines.on('close', () => resolve(replies[1])));
}

// 'YYYY-MM-DD HH:MM:SS' (giờ máy) -> Timestamp
const ts = (s) => (s ? Timestamp.fromDate(new Date(s.replace(' ', 'T'))) : null);

const dump = await pythonDump();
if (empty) for (const k of Object.keys(dump)) if (Array.isArray(dump[k])) dump[k] = [];
const { store } = fromPythonDump(dump);
const firstProp = dump.properties.length ? Math.min(...dump.properties.map((p) => p.id)) : null;
store.col('members').delete('owner@test.vn');
store.put('members', 'chu@nha.test', { id: 1, name: 'Chủ nhà', email: 'chu@nha.test', role: 'owner', property_ids: [], active: true });
if (!empty) store.put('members', 'an@nha.test', { id: 901, name: 'An', email: 'an@nha.test', phone: '', role: 'manager',
  property_ids: [firstProp], active: true, last_login: null });
store.put('config', 'people', { list: empty ? {} : { 901: { name: 'An', property_ids: [firstProp], active: true } } });
store.put('config', 'summary', { property_count: dump.properties.length });

const env = await initializeTestEnvironment({ projectId: 'demo-nhatro', firestore: { host: '127.0.0.1', port: 8080 } });
await env.clearFirestore();
let n = 0;
await env.withSecurityRulesDisabled(async (ctx) => {
  const f = ctx.firestore();
  const now = Timestamp.now();
  for (const [col, map] of store.cols) {
    for (const [key, row] of map) {
      const data = { ...row };
      if (col === 'activity') data.at = ts(row.at) || now;
      else if (col !== 'members' && col !== 'config') data.updated_at = ts(row.updated_at) || now;
      if ('last_login' in data) data.last_login = ts(data.last_login);
      await setDoc(doc(f, col, key), data);
      n += 1;
    }
  }
});
await env.cleanup();
console.log(`Đã nạp ${n} tài liệu (hạt giống ${seed}).`);
