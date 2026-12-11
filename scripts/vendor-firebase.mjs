// Chép thư viện Firebase (bản chạy thẳng trong trình duyệt) từ node_modules vào app/static/vendor/firebase,
// đổi đường dẫn gstatic.com thành file cạnh bên để app không tải mã từ nơi khác (CSP script-src 'self').
// Chạy lại sau khi nâng cấp gói firebase: npm run vendor
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const src = new URL('../node_modules/firebase/', import.meta.url);
const dest = new URL('../app/static/vendor/firebase/', import.meta.url);
const version = JSON.parse(readFileSync(new URL('package.json', src))).version;
mkdirSync(dest, { recursive: true });
for (const name of ['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js']) {
  let code = readFileSync(new URL(name, src), 'utf8');
  code = code.replaceAll(`https://www.gstatic.com/firebasejs/${version}/`, './');
  code = code.replace(/\n\/\/# sourceMappingURL=.*$/, '\n');
  if (code.includes('https://www.gstatic.com/firebasejs/')) throw new Error(`${name}: còn đường dẫn gstatic`);
  writeFileSync(new URL(name, dest), code);
  console.log(`${name}: ${(code.length / 1024).toFixed(0)} KB`);
}
writeFileSync(new URL('VERSION', dest), `${version}\n`);
