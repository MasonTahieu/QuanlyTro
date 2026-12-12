// Điền tờ khai CT01 (Tờ khai thay đổi thông tin cư trú) trên đúng mẫu gốc của Thông tư 116/2026/TT-BCA.
// Mẫu (forms/ct01-template.js) cắt nguyên văn từ file Word của Công báo; app chỉ chèn chữ vào các chỗ trống
// đã đánh dấu, phần còn lại của mẫu giữ nguyên. Không dùng DOM để chạy được cả trong bài kiểm thử (Node).
import { fullAddress } from './backend/settings.js';
import { zip } from './backend/xlsx.js';

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// Chữ điền vào: Times New Roman 13 (như chữ của mẫu), bảng thành viên 12.
const FONT = '<w:rFonts w:ascii="Times New Roman" w:eastAsia="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>'
  + '<w:color w:val="000000"/>';
const RPR = {
  sp: `<w:rPr>${FONT}<w:sz w:val="26"/><w:szCs w:val="26"/><w:lang w:val="vi-VN"/></w:rPr>`,
  box: `<w:rPr>${FONT}<w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr>`,
  cell: `<w:rPr>${FONT}<w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="vi-VN"/></w:rPr>`,
};
const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

const escXml = (s) => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const run = (rPr, text) => `<w:r>${rPr}<w:t xml:space="preserve">${escXml(text)}</w:t></w:r>`;
const textOf = (xml) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

// Độ rộng ước tính của chữ, tính bằng số dấu chấm (Times New Roman 13): chữ hoa ~3 dấu chấm,
// chữ số 2, chữ thường ~2,2 (có dấu), khoảng trắng 1. Dùng để bớt đúng số dấu chấm khi điền, dòng giữ độ dài như mẫu.
function dotWidth(text) {
  let w = 0;
  for (const ch of String(text).normalize('NFC')) {
    if (ch === ' ') w += 1;
    else if (/\d/.test(ch)) w += 2;
    else if (ch !== ch.toLocaleLowerCase('vi')) w += 3;
    else w += 2.2;
  }
  return Math.ceil(w) + 2; // chừa thêm một chút để dòng không bị tràn xuống dòng dưới
}

// Dòng (8) dưới ô ký của mẫu in chữ nhỏ: chữ điền giữ đúng kiểu chữ đó. Chỗ khác dùng cỡ 13 như nhãn.
const SMALL_KEYS = /^(so_huu|giam_ho)_/;

/** Thay dòng chấm gõ sẵn (giữ định dạng run gốc cho phần chấm còn lại). */
function fillSlot(original, value, mode, key) {
  const rPr = original.match(/<w:rPr>.*?<\/w:rPr>/s)?.[0] || RPR.sp;
  const valueRPr = SMALL_KEYS.test(key) ? rPr : RPR.sp;
  const text = textOf(original);
  const dots = (text.match(/\./g) || []).length;
  const tail = text.match(/\s*$/)[0];
  if (mode === 'replace') return run(valueRPr, value);
  if (mode === 'after') value = ` ${value}`; // sau dấu hai chấm của nhãn ('after-nosp': nhãn đã có khoảng trắng)
  const left = Math.max(dots - dotWidth(value), 0);
  if (mode === 'center') {
    const l = Math.floor(left / 2);
    return (l ? run(rPr, '.'.repeat(l)) : '') + run(valueRPr, value) + run(rPr, '.'.repeat(left - l) + tail);
  }
  return run(valueRPr, value) + (left ? run(rPr, '.'.repeat(left) + tail) : (tail ? run(rPr, tail) : ''));
}

/** Điền một bản CT01: values là { tên chỗ trống: chữ }. Chỗ không có chữ giữ nguyên như mẫu gốc. */
export function fillBody(body, values) {
  const get = (key) => {
    const v = values[key];
    return v === undefined || v === null ? '' : String(v).trim();
  };
  return body.map((xml) => xml
    .replace(/⟦L\|([^⟧]+)⟧(.*?)⟦\/L⟧/gs, (_, key, line) => (get(key) ? '' : line))
    .replace(/⟦S\|([^|]+)\|([^⟧]*)⟧(.*?)⟦\/S⟧/gs, (_, key, mode, original) => (get(key) ? fillSlot(original, get(key), mode, key) : original))
    .replace(/⟦I\|([^|]+)\|([^⟧]*)⟧/g, (_, key, mode) => {
      const v = get(key);
      if (!v) return '';
      return run(RPR[mode] || RPR.sp, mode === 'sp' ? ` ${v}` : v);
    })).join('');
}

/** File Word gồm một hay nhiều tờ khai (mỗi tờ bắt đầu ở trang mới). */
export function buildCt01Docx(template, forms) {
  const body = forms.map((values) => fillBody(template.CT01_BODY, values)).join(PAGE_BREAK);
  const files = template.CT01_FILES.map(([name, content]) => [name,
    name === 'word/document.xml' ? content.replace('⟦BODY⟧', () => body) : content]);
  return zip(files);
}

// ---------------------------------------------------------------------------
// Nội dung điền cho từng mục
// ---------------------------------------------------------------------------
const pad2 = (n) => String(n).padStart(2, '0');
const dmy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
export const upperVi = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('vi');
/** "trần văn minh" -> "Trần Văn Minh". */
export const titleVi = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi')
  .replace(/(^|\s)(\S)/g, (_, sp, ch) => sp + ch.toLocaleUpperCase('vi'));
const lowerFirst = (s) => (s ? s.charAt(0).toLocaleLowerCase('vi') + s.slice(1) : '');

export function addMonthsISO(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = total % 12 + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad2(nm)}-${pad2(Math.min(d, last))}`;
}

/** Tuổi tròn tại ngày `today` (ISO). */
export function ageOn(birth, today) {
  if (!birth) return null;
  const [by, bm, bd] = birth.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** Số định danh hợp lệ cho tờ khai: đúng 12 chữ số (bỏ khoảng trắng). */
export const idDigits = (s) => {
  const d = String(s || '').replace(/\s/g, '');
  return /^\d{12}$/.test(d) ? d : '';
};

/** "Công an phường Hà Đông, Thành phố Hà Nội" từ phường/xã và tỉnh/thành của nhà. */
export function policeOffice(prop) {
  const ward = String(prop?.ward || '').trim();
  const province = String(prop?.province || '').trim();
  if (!ward) return '';
  return `Công an ${lowerFirst(ward)}${province ? `, ${province}` : ''}`;
}

/** "phòng P01" (không lặp chữ "phòng" khi tên phòng đã có). */
export function roomPhrase(room) {
  const name = String(room?.name || room?.code || '').trim();
  if (!name) return '';
  return /^phòng\b/i.test(name) ? lowerFirst(name) : `phòng ${name}`;
}

/**
 * Hạn tạm trú đề nghị: theo hợp đồng nếu có, không quá 2 năm từ ngày đăng ký (Luật Cư trú Đ27).
 * Trả về { until, byContract }.
 */
export function residenceUntil(tenant, today) {
  const max = addMonthsISO(today, 24);
  if (tenant?.end_date && tenant.end_date > today) {
    return tenant.end_date <= max ? { until: tenant.end_date, byContract: true } : { until: max, byContract: false };
  }
  return { until: max, byContract: false };
}

/** Mục 10: "Đề nghị đăng ký tạm trú tại phòng P01, số 18 ..., phường ..., thành phố ..., thời hạn ... ". */
export function requestText(room, prop, until, byContract) {
  const where = [roomPhrase(room), fullAddress(prop)].filter(Boolean).join(', ');
  return `Đề nghị đăng ký tạm trú tại ${where || '...'}, thời hạn tạm trú đến ngày ${dmy(until)}`
    + `${byContract ? ' theo hợp đồng thuê nhà' : ''}.`;
}

/**
 * Giá trị điền cho một tờ khai.
 * main: người kê khai (cũng là chủ hộ). members: [{ tenant, relation }] cùng đăng ký trong hộ (mục 11).
 * opts: { kinhGui, request, ownerViaVneid, ownerName, ownerId }.
 * Dòng "…, ngày … tháng … năm …" ở các ô ký để trống như mẫu: người ký tự ghi khi ký
 * (ô ký hẹp, ghi đủ địa danh và ngày bằng chữ in sẽ tràn dòng, đẩy lệch trang).
 */
export function ct01Values(main, members, opts) {
  const v = {};
  v.kinh_gui = opts.kinhGui;
  v.ho_ten = upperVi(main.name);
  if (main.birth_date) {
    v.ns_ngay = main.birth_date.slice(8, 10);
    v.ns_thang = main.birth_date.slice(5, 7);
    v.ns_nam = main.birth_date.slice(0, 4);
  }
  v.gioi_tinh = main.gender || '';
  const id = idDigits(main.id_number);
  for (let k = 1; k <= 12; k += 1) {
    v[`dd_${k}`] = id ? id[k - 1] : '';
    v[`cd_${k}`] = id ? id[k - 1] : '';
  }
  v.sdt = main.phone || '';
  v.email = main.email || '';
  // Người thuê lập hộ tạm trú mới: tự mình là chủ hộ (chú thích (2) của mẫu).
  // Chỉ mục 1 (tên khai sinh) viết hoa như trên CCCD; các chỗ khác viết thường cho vừa dòng chấm của mẫu.
  v.chu_ho = titleVi(main.name);
  v.quan_he = 'Chủ hộ';
  v.noi_dung = opts.request;
  members.slice(0, 9).forEach(({ tenant: t, relation }, i) => {
    const r = i + 1;
    v[`tv${r}_0`] = String(r);
    v[`tv${r}_1`] = titleVi(t.name);
    v[`tv${r}_2`] = dmy(t.birth_date);
    v[`tv${r}_3`] = t.gender || '';
    v[`tv${r}_4`] = idDigits(t.id_number) || '';
    v[`tv${r}_5`] = relation || '';
  });
  if (opts.ownerViaVneid) {
    v.so_huu_ten = titleVi(opts.ownerName);
    v.so_huu_dinh_danh = idDigits(opts.ownerId);
  }
  return v;
}

/**
 * Những gì còn thiếu (cảnh báo trước khi xuất). Không chặn: thiếu thì dòng đó để trống như mẫu, viết tay sau.
 */
export function ct01Problems(people, prop, opts, today) {
  const out = [];
  for (const t of people) {
    const miss = [];
    if (!idDigits(t.id_number)) miss.push(t.id_number ? 'số CCCD chưa đủ 12 số' : 'số CCCD');
    if (!t.birth_date) miss.push('ngày sinh');
    if (!t.gender) miss.push('giới tính');
    if (miss.length) out.push(`${t.name}: thiếu ${miss.join(', ')}.`);
    const age = ageOn(t.birth_date, today);
    if (age !== null && age < 18) {
      out.push(`${t.name} chưa đủ 18 tuổi: cần cha, mẹ hoặc người giám hộ ký ô "Ý kiến của cha hoặc mẹ hoặc người giám hộ".`);
    }
  }
  const missHouse = [];
  if (!String(prop?.address || '').trim()) missHouse.push('số nhà, đường');
  if (!String(prop?.ward || '').trim()) missHouse.push('phường/xã');
  if (!String(prop?.province || '').trim()) missHouse.push('tỉnh/thành phố');
  if (missHouse.length) out.push(`Địa chỉ nhà thiếu ${missHouse.join(', ')} (Cài đặt → Thông tin nhà trọ).`);
  if (opts.ownerViaVneid && (!String(opts.ownerName || '').trim() || !idDigits(opts.ownerId))) {
    out.push('Xác nhận qua VNeID cần họ tên và số CCCD 12 số của chủ nhà (Cài đặt → Thông tin nhà trọ).');
  }
  return out;
}
