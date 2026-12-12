// Đọc nội dung mã QR in ở mặt trước thẻ Căn cước công dân / Căn cước. Không dùng DOM (chạy được trong Node).
//
// Nội dung là các trường cách nhau bởi dấu "|":
//   số định danh (12 số) | số CMND cũ (có thể trống) | họ và tên | ngày sinh ddmmyyyy | giới tính |
//   nơi thường trú | ngày cấp ddmmyyyy [| các trường khác ở thẻ mới: bỏ qua]

const pad2 = (n) => String(n).padStart(2, '0');

/** "ddmmyyyy" -> "yyyy-mm-dd" (ngày phải có thật), sai thì ''. */
export function qrDate(s) {
  const m = /^(\d{2})(\d{2})(\d{4})$/.exec(String(s || '').trim());
  if (!m) return '';
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1900) return '';
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

const clean = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim();

/** "NGUYỄN VĂN AN" -> "Nguyễn Văn An"; tên đã viết thường/hoa đúng thì giữ nguyên. */
export function nameCase(s) {
  const name = clean(s);
  if (name !== name.toLocaleUpperCase('vi') || name === name.toLocaleLowerCase('vi')) return name;
  return name.toLocaleLowerCase('vi').replace(/(^|\s)(\S)/g, (_, sp, ch) => sp + ch.toLocaleUpperCase('vi'));
}

/**
 * Một số trình đọc mã trả chữ UTF-8 bị đọc nhầm thành Latin-1 ("Nguyá»…n"). Đổi lại cho đúng;
 * chữ đã đúng thì giữ nguyên.
 */
export function fixMojibake(text) {
  const s = String(text || '');
  if (!/[À-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s;
  try {
    const bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { return s; }
}

/** Đọc chuỗi trong mã QR. Không phải mã của CCCD thì trả về null. */
export function parseCccdQr(text) {
  const parts = fixMojibake(text).replace(/^﻿/, '').trim().split('|').map(clean);
  if (parts.length < 6) return null;
  const id = parts[0].replace(/\s/g, '');
  if (!/^\d{12}$/.test(id)) return null;
  const birth = qrDate(parts[3]);
  const name = nameCase(parts[2]);
  if (!name || !birth) return null;
  const g = parts[4].toLocaleLowerCase('vi');
  const gender = g === 'nam' ? 'Nam' : (g === 'nữ' || g === 'nu') ? 'Nữ' : '';
  return {
    id_number: id,
    old_id: /^\d{9}$/.test(parts[1]) ? parts[1] : '',
    name,
    birth_date: birth,
    gender,
    hometown: parts[5] || '',
    issued: qrDate(parts[6]),
  };
}

/** Bytes (UTF-8) của mã QR -> chữ. */
export function qrBytesToText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
  } catch {
    return String.fromCharCode(...bytes);
  }
}
