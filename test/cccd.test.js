// Đọc mã QR trên CCCD: nội dung giả, ảnh mẫu test/fixtures/cccd-qr-gia.png (không phải dữ liệu thật).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { fixMojibake, nameCase, parseCccdQr, qrBytesToText, qrDate } from '../app/static/js/cccd.js';
import jsQR from '../app/static/vendor/jsqr/jsQR.js';

/** Giải PNG 8-bit RGBA/RGB/xám, không xen kẽ (đủ cho ảnh mẫu). */
function decodePng(buf) {
  let p = 8;
  let w = 0; let h = 0; let type = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const kind = buf.toString('latin1', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); type = data[9]; assert.equal(data[8], 8); }
    if (kind === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const bpp = { 0: 1, 2: 3, 6: 4 }[type];
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y += 1) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const b = y ? px[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
      const pa = Math.abs(b - c); const pb = Math.abs(a - c); const pc = Math.abs(a + b - 2 * c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      px[y * stride + x] = (v + pred) & 255;
    }
  }
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    const s = px.subarray(i * bpp, i * bpp + bpp);
    rgba.set(bpp === 1 ? [s[0], s[0], s[0], 255] : [s[0], s[1], s[2], bpp === 4 ? s[3] : 255], i * 4);
  }
  return { w, h, rgba };
}

test('đọc nội dung QR của CCCD', () => {
  const r = parseCccdQr('001198012345|123456789|Nguyễn Thị Lan|15031998|Nữ|Số 12, thôn Đông, Xã Thanh Lâm, Thành phố Hà Nội|20042021');
  assert.deepEqual(r, {
    id_number: '001198012345', old_id: '123456789', name: 'Nguyễn Thị Lan', birth_date: '1998-03-15', gender: 'Nữ',
    hometown: 'Số 12, thôn Đông, Xã Thanh Lâm, Thành phố Hà Nội', issued: '2021-04-20',
  });
  // Thẻ không có CMND cũ, tên viết hoa, có trường thừa ở cuối (thẻ mới).
  const r2 = parseCccdQr('001099000111||TRẦN VĂN MINH|02071999|Nam|Tổ 3, Phường Hà Đông, Thành phố Hà Nội|10052024|thêm|nữa\n');
  assert.equal(r2.name, 'Trần Văn Minh');
  assert.equal(r2.old_id, '');
  assert.equal(r2.gender, 'Nam');
  assert.equal(r2.birth_date, '1999-07-02');
  // Chữ tổ hợp (NFD) đổi về dạng chuẩn.
  assert.equal(parseCccdQr('001099000111||Lê Thị Hoa'.normalize('NFD') + '|01012000|Nữ|Hà Nội|01012021').name, 'Lê Thị Hoa');
  // Không phải mã CCCD.
  for (const bad of ['', 'https://example.com', '00020101021238570010A000000727', '12345|x|Tên|01012000|Nam|Hà Nội',
    '001099000111||Tên|31022000|Nam|Hà Nội|01012021', '001099000111||Tên|01012000']) {
    assert.equal(parseCccdQr(bad), null, bad);
  }
});

test('ngày, tên và chữ bị đọc nhầm mã', () => {
  assert.equal(qrDate('29022000'), '2000-02-29');
  assert.equal(qrDate('29022001'), '');
  assert.equal(qrDate('1503198'), '');
  assert.equal(nameCase('NGUYỄN THỊ LAN'), 'Nguyễn Thị Lan');
  assert.equal(nameCase('Nguyễn  Thị Lan '), 'Nguyễn Thị Lan');
  const text = 'Nguyễn Thị Lan|Nữ';
  const latin1 = Array.from(Buffer.from(text, 'utf8'), (b) => String.fromCharCode(b)).join('');
  assert.notEqual(latin1, text);
  assert.equal(fixMojibake(latin1), text);
  assert.equal(fixMojibake(text), text);
  assert.equal(qrBytesToText([...Buffer.from(text, 'utf8')]), text);
});

test('giải ảnh mã QR mẫu bằng jsQR rồi đọc ra thông tin', () => {
  const { w, h, rgba } = decodePng(readFileSync(new URL('./fixtures/cccd-qr-gia.png', import.meta.url)));
  const code = jsQR(rgba, w, h);
  assert.ok(code, 'phải đọc được mã QR');
  const r = parseCccdQr(qrBytesToText(code.binaryData));
  assert.equal(r.id_number, '001198012345');
  assert.equal(r.name, 'Nguyễn Thị Lan');
  assert.equal(r.hometown, 'Số 12, thôn Đông, Xã Thanh Lâm, Thành phố Hà Nội');
});
