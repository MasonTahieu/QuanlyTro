// Tờ khai CT01: điền trên đúng mẫu gốc (Thông tư 116/2026/TT-BCA, file Word của Công báo).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import * as template from '../app/static/js/forms/ct01-template.js';
import {
  buildCt01Docx, ct01Problems, ct01Values, fillBody, policeOffice, requestText, residenceUntil, titleVi,
} from '../app/static/js/ct01-fill.js';

/** Đọc các file trong một file zip (đủ cho docx: không nén hoặc deflate). */
function unzip(buf) {
  const files = {};
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8);
    const size = buf.readUInt32LE(p + 18);
    const nameLen = buf.readUInt16LE(p + 26);
    const extra = buf.readUInt16LE(p + 28);
    const name = buf.subarray(p + 30, p + 30 + nameLen).toString('utf8').replace(/\\/g, '/');
    const data = buf.subarray(p + 30 + nameLen + extra, p + 30 + nameLen + extra + size);
    files[name] = method === 8 ? inflateRawSync(data) : data;
    p += 30 + nameLen + extra + size;
  }
  return files;
}

const textOf = (xml) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
const paragraphs = (xml) => [...xml.matchAll(/<w:p\b[^>]*>.*?<\/w:p>/gs)].map((m) => textOf(m[0]).normalize('NFC'));

// Chữ của mẫu CT01 lấy thẳng từ file Word của Công báo (không qua script tạo mẫu).
function officialParagraphs() {
  const src = unzip(readFileSync(new URL('../scripts/mau-goc/TT-116-2026-BCA-cong-bao-435.docx', import.meta.url)));
  const all = paragraphs(src['word/document.xml'].toString('utf8'));
  const start = all.findIndex((t) => t.startsWith('Mẫu CT01 ban hành'));
  const end = all.findIndex((t, i) => i > start && t.startsWith('Mẫu CT02 ban hành'));
  return all.slice(start, end);
}

const prop = { name: 'Vạn Phúc Homes', address: 'Số 18 ngõ 25 đường Vạn Phúc', ward: 'Phường Hà Đông', province: 'Thành phố Hà Nội' };
const room = { code: 'P01', name: '' };
const lan = { name: 'Nguyễn Thị Lan', birth_date: '1998-03-15', gender: 'Nữ', id_number: '001198012345', phone: '0912345678',
  email: 'lan@gmail.com', end_date: '2027-12-31' };
const minh = { name: 'trần văn minh', birth_date: '2010-07-02', gender: 'Nam', id_number: '001210000111' };
const today = '2026-12-12';

test('không điền gì: chữ giống hệt mẫu gốc của Công báo', () => {
  const empty = paragraphs(fillBody(template.CT01_BODY, {}));
  assert.deepEqual(empty, officialParagraphs());
});

test('điền đủ: thông tin vào đúng chỗ, phần chữ của mẫu giữ nguyên', () => {
  const { until, byContract } = residenceUntil(lan, today);
  assert.deepEqual([until, byContract], ['2027-12-31', true]);
  const opts = {
    kinhGui: policeOffice(prop), request: requestText(room, prop, until, byContract),
    ownerViaVneid: true, ownerName: 'lê văn chủ', ownerId: '001070000999',
  };
  assert.equal(opts.kinhGui, 'Công an phường Hà Đông, Thành phố Hà Nội');
  assert.equal(opts.request, 'Đề nghị đăng ký tạm trú tại phòng P01, Số 18 ngõ 25 đường Vạn Phúc, Phường Hà Đông, '
    + 'Thành phố Hà Nội, thời hạn tạm trú đến ngày 31/12/2027 theo hợp đồng thuê nhà.');
  const values = ct01Values(lan, [{ tenant: minh, relation: 'Em' }], opts);
  const xml = fillBody(template.CT01_BODY, values);
  const ps = paragraphs(xml);
  const line = (start) => ps.find((t) => t.startsWith(start));
  assert.match(line('Kính gửi'), /^Kính gửi\(1\): Công an phường Hà Đông, Thành phố Hà Nội\.*$/);
  assert.equal(line('1. Họ, chữ đệm và tên khai sinh'), '1. Họ, chữ đệm và tên khai sinh: NGUYỄN THỊ LAN');
  assert.match(line('2. Ngày, tháng, năm sinh'), /^2\. Ngày, tháng, năm sinh:\.*15\.*\/\.*03\.*\.\/ \.*1998\.*\s*3\. Giới tính: Nữ$/);
  assert.match(line('5. Số điện thoại'), /^5\. Số điện thoại liên hệ: 0912345678\.+6\. Email: lan@gmail\.com$/);
  assert.match(line('7. Họ, chữ đệm và tên chủ hộ'), /^7\. Họ, chữ đệm và tên chủ hộ\(2\): Nguyễn Thị Lan\.* 8\. Mối quan hệ với chủ hộ: Chủ hộ\.*$/);
  assert.equal(line('10. Nội dung đề nghị'), `10. Nội dung đề nghị(3): ${opts.request}`);
  // 12 ô số định danh (mục 4 và mục 9): mỗi chữ số một ô.
  const digits = ps.filter((t) => /^\d$/.test(t)).join('');
  assert.ok(digits.startsWith('001198012345001198012345'), digits);
  // Bảng thành viên.
  const head = ps.findIndex((t) => t.trim() === 'với chủ hộ');
  assert.ok(head > 0, 'không thấy tiêu đề bảng thành viên');
  const tableRow = ps.slice(head + 1, head + 7);
  assert.deepEqual(tableRow, ['1', 'Trần Văn Minh', '02/07/2010', 'Nam', '001210000111', 'Em']);
  // Ô ký, dòng (8).
  // Dòng ngày ký ở cả 4 ô để trống như mẫu (người ký tự ghi).
  assert.equal(ps.filter((t) => /^\.+,\s*ngày\.+tháng\.+năm\.+$/.test(t)).length, 4);
  assert.ok(ps.some((t) => t.startsWith('(8) Họ và tên: Lê Văn Chủ')));
  assert.ok(ps.some((t) => t.startsWith('(8) Số định danh cá nhân: 001070000999')));

  // Bỏ hết chữ đã điền thì còn lại đúng chữ của mẫu: mọi đoạn của mẫu gốc vẫn có mặt theo thứ tự,
  // các đoạn chú thích (không có chỗ điền) giống hệt.
  const official = officialParagraphs();
  // Nội dung mục 10 đã điền chiếm chỗ dòng chấm viết tiếp ngay sau nó.
  const item10 = official.findIndex((t) => t.startsWith('10. Nội dung đề nghị'));
  assert.equal(official[item10 + 1], '');
  official.splice(item10 + 1, 1);
  const notes = official.slice(official.findIndex((t) => t === 'Chú thích:'));
  assert.deepEqual(ps.slice(ps.indexOf('Chú thích:')), notes);
  assert.equal(ps.length, official.length);
  for (let i = 0; i < ps.length; i += 1) {
    const labels = official[i].replace(/\.{2,}/g, '').split(/[:/]/).map((x) => x.trim()).filter((x) => x.length > 3);
    const filled = ps[i].replace(/\.{2,}/g, '');
    for (const label of labels) assert.ok(filled.includes(label), `đoạn ${i} mất chữ "${label}"`);
  }
});

test('file Word: nhiều tờ khai mỗi tờ một trang, XML hợp lệ, đủ các phần', () => {
  const opts = { kinhGui: 'Công an phường X', request: 'Đề nghị <thử> & kiểm tra' };
  const bytes = buildCt01Docx(template, [ct01Values(lan, [], opts), ct01Values(minh, [], opts)]);
  const files = unzip(Buffer.from(bytes));
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels', 'word/styles.xml']) {
    assert.ok(files[name], `thiếu ${name}`);
  }
  const doc = files['word/document.xml'].toString('utf8');
  assert.ok(!doc.includes('⟦'), 'còn dấu chỗ điền');
  assert.ok(doc.includes('Đề nghị &lt;thử&gt; &amp; kiểm tra'), 'phải mã hoá ký tự đặc biệt');
  assert.equal((doc.match(/<w:br w:type="page"\/>/g) || []).length, 1);
  assert.equal((doc.match(/<w:sectPr\b/g) || []).length, 1);
  assert.match(doc, /<w:pgSz w:w="11907" w:h="16840"/, 'khổ A4 như mẫu');
  // Mọi tài nguyên được tham chiếu đều có trong file.
  const rels = files['word/_rels/document.xml.rels'].toString('utf8');
  for (const [, target] of rels.matchAll(/Target="([^"]+)"/g)) assert.ok(files[`word/${target}`], `thiếu word/${target}`);
  assert.ok(!/header|footer|customXml/.test(rels), 'không còn đầu/chân trang của Công báo');
  // Thẻ mở/đóng cân bằng (XML hợp lệ ở mức đơn giản).
  for (const tag of ['w:p', 'w:r', 'w:t', 'w:tbl', 'w:tr', 'w:tc']) {
    const open = (doc.match(new RegExp(`<${tag}(?=[ >])[^>]*[^/]>|<${tag}>`, 'g')) || []).length;
    const close = (doc.match(new RegExp(`</${tag}>`, 'g')) || []).length;
    assert.equal(open, close, `thẻ ${tag} không cân bằng`);
  }
});

test('hạn tạm trú tối đa 2 năm; cảnh báo thiếu thông tin và người chưa đủ 18 tuổi', () => {
  assert.deepEqual(residenceUntil({ end_date: '2030-01-01' }, today), { until: '2028-12-12', byContract: false });
  assert.deepEqual(residenceUntil({}, today), { until: '2028-12-12', byContract: false });
  assert.deepEqual(residenceUntil({ end_date: '2026-01-01' }, today), { until: '2028-12-12', byContract: false });
  const problems = ct01Problems([{ name: 'An', id_number: '123' }, minh], { address: 'Số 1' }, { ownerViaVneid: true }, today);
  assert.deepEqual(problems, [
    'An: thiếu số CCCD chưa đủ 12 số, ngày sinh, giới tính.',
    'trần văn minh chưa đủ 18 tuổi: cần cha, mẹ hoặc người giám hộ ký ô "Ý kiến của cha hoặc mẹ hoặc người giám hộ".',
    'Địa chỉ nhà thiếu phường/xã, tỉnh/thành phố (Cài đặt → Thông tin nhà trọ).',
    'Xác nhận qua VNeID cần họ tên và số CCCD 12 số của chủ nhà (Cài đặt → Thông tin nhà trọ).',
  ]);
  assert.equal(policeOffice({ ward: 'Xã Tân Lập' }), 'Công an xã Tân Lập');
  assert.equal(titleVi('trần  VĂN minh'), 'Trần Văn Minh');
});
