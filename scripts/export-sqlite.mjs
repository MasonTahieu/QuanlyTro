// Chuyển dữ liệu của app cũ (file SQLite) thành file sao lưu JSON để khôi phục vào app mới.
//   node scripts/export-sqlite.mjs [đường-dẫn-nhatro.db] [file-ra.json]
// Mặc định đọc data/nhatro.db của thư mục app, ghi vào migration/ (không đưa lên GitHub).
// Chỉ đọc: file .db được chép sang thư mục tạm trước khi mở.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createBackend } from '../app/static/js/backend/api.js';
import { fromPythonDump } from '../test/support/memory-store.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function pythonDump(dbPath) {
  const proc = spawn('python3', ['-I', join(ROOT, 'test/py/api_driver.py')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: proc.stdout });
  const replies = [];
  lines.on('line', (l) => replies.push(JSON.parse(l)));
  for (const msg of [{ op: 'open', db: dbPath }, { op: 'dump' }]) proc.stdin.write(JSON.stringify(msg) + '\n');
  proc.stdin.end();
  return new Promise((ok) => lines.on('close', () => ok(replies[1])));
}

const pad = (n) => String(n).padStart(2, '0');

/** Bảng của app cũ -> nội dung file sao lưu (giống hệt nút "Tải bản sao lưu" của app mới). */
export async function toBackup(dump, now = new Date()) {
  const { store, ids } = fromPythonDump(dump);
  store.col('members').delete('owner@test.vn'); // chỗ giữ chỗ của bộ kiểm thử, không phải người thật
  if (dump.users.length) {
    throw new Error(`App cũ có ${dump.users.length} tài khoản người quản lý. App mới cần email Google của họ: `
      + 'hãy thêm lại họ trong Cài đặt sau khi khôi phục. (Script chưa hỗ trợ chuyển tài khoản.)');
  }
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const clock = { today: () => today, minute: () => `${today}T${pad(now.getHours())}:${pad(now.getMinutes())}` };
  const backend = createBackend({ store, ids, clock });
  const res = await backend.handle('GET', '/api/backup', null, { owner: true, email: '' });
  if (res.status !== 200) throw new Error(res.body.error);
  return res.body.backup;
}

async function main() {
  const src = resolve(process.argv[2] || join(ROOT, '..', '..', 'data', 'nhatro.db'));
  if (!existsSync(src)) throw new Error(`Không thấy file dữ liệu: ${src}`);
  const tmp = mkdtempSync(join(tmpdir(), 'nhatro-export-'));
  try {
    const copy = join(tmp, 'nhatro.db');
    copyFileSync(src, copy);
    const backup = await toBackup(await pythonDump(copy));
    const d = new Date();
    const out = resolve(process.argv[3] || join(ROOT, 'migration', `sao-luu-tu-app-cu-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(backup, null, 1));
    const c = backup.collections;
    console.log(`Đã ghi ${out}`);
    console.log(`${c.properties.length} nhà, ${c.rooms.length} phòng, ${c.tenants.length} người thuê, ${c.invoices.length} hoá đơn, `
      + `${c.payments.length} lần thu, ${c.transactions.length} khoản thu chi, ${c.readings.length} chỉ số đang ghi.`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
