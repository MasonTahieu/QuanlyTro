// Xuất dữ liệu ra file Excel (.xlsx), tự viết, không cần thư viện ngoài.
// Viết lại từ app/xlsx_export.py: cùng các sheet, cột, định dạng (xem test/xlsx-diff.test.js).

import { fullAddress } from './settings.js';

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const ILLEGAL_XML = /[\x00-\x08\x0b\x0c\x0e-\x1f]/g;
const STATUS_LABEL = { paid: 'Đã thu đủ', partial: 'Thu một phần', unpaid: 'Chưa thu' };

// Chỉ số style trong styles.xml
const S_TEXT = 0;
const S_HEADER = 1;
const S_MONEY = 2;
const S_DATE = 3;
const S_NUM = 4;
const S_BOLD_MONEY = 5;
const S_BOLD = 6;
const S_MONTH = 7; // tháng (ngày 1 của tháng, hiện mm/yyyy)

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="mm/yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7EFEA"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8FA39A"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pyStr = (v) => (v === true ? 'True' : v === false ? 'False' : String(v));
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cmpTuple = (a, b) => {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i];
    const y = b[i];
    const d = Array.isArray(x) ? cmpTuple(x, y) : cmp(x, y);
    if (d) return d;
  }
  return 0;
};
const sortBy = (arr, key) => arr.slice().sort((a, b) => cmpTuple(key(a), key(b)));
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function colLetter(idx) {
  let n = idx + 1;
  let letters = '';
  while (n) {
    const rem = (n - 1) % 26;
    n = Math.floor((n - 1) / 26);
    letters = String.fromCharCode(65 + rem) + letters;
  }
  return letters;
}

function isoDays(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).slice(0, 10));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (String(value).slice(0, 10).length !== 10 || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d || y < 1) return null;
  return Math.round((t - EXCEL_EPOCH) / 86400000);
}

export class Sheet {
  /**
   * columns: [tiêu đề, độ rộng, kiểu] với kiểu là text | money | date | month | num.
   * filter: thêm nút lọc ở dòng tiêu đề (sheet danh sách).
   */
  constructor(name, columns, { filter = false } = {}) {
    this.name = Array.from(name).slice(0, 31).join('');
    this.columns = columns;
    this.rows = [];
    this.filter = filter;
  }

  /** Vùng có nút lọc, VD A1:X62; null nếu không lọc. */
  filterRef() {
    if (!this.filter || !this.rows.length) return null;
    return `A1:${colLetter(this.columns.length - 1)}${this.rows.length + 1}`;
  }

  add(values, bold = false) {
    this.rows.push([values, bold]);
  }

  cell(ref, value, kind, bold) {
    if (value === null || value === undefined || value === '') return '';
    if (kind === 'month' && /^\d{4}-\d{2}$/.test(String(value))) {
      const days = isoDays(`${value}-01`);
      if (days !== null) return `<c r="${ref}" s="${S_MONTH}"><v>${days}</v></c>`;
    }
    if (kind === 'date') {
      const days = isoDays(value);
      if (days !== null) return `<c r="${ref}" s="${S_DATE}"><v>${days}</v></c>`;
      kind = 'text';
    }
    if ((kind === 'money' || kind === 'num') && typeof value === 'number') {
      const style = bold && kind === 'money' ? S_BOLD_MONEY : (kind === 'money' ? S_MONEY : S_NUM);
      return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
    }
    const txt = escape(pyStr(value).replace(ILLEGAL_XML, ''));
    return `<c r="${ref}" t="inlineStr" s="${bold ? S_BOLD : S_TEXT}"><is><t xml:space="preserve">${txt}</t></is></c>`;
  }

  xml() {
    const out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
      + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" '
      + 'activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
      '<sheetFormatPr defaultRowHeight="15"/>', '<cols>'];
    this.columns.forEach(([, width], i) => out.push(`<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`));
    out.push('</cols><sheetData>');
    const header = this.columns.map(([h], i) => `<c r="${colLetter(i)}1" t="inlineStr" s="${S_HEADER}"><is><t>${escape(h)}</t></is></c>`).join('');
    out.push(`<row r="1" ht="30" customHeight="1">${header}</row>`);
    this.rows.forEach(([values, bold], k) => {
      const r = k + 2;
      const cells = values.map((v, i) => this.cell(`${colLetter(i)}${r}`, v, i < this.columns.length ? this.columns[i][2] : 'text', bold)).join('');
      out.push(`<row r="${r}">${cells}</row>`);
    });
    out.push('</sheetData>');
    if (this.filterRef()) out.push(`<autoFilter ref="${this.filterRef()}"/>`);
    out.push('</worksheet>');
    return out.join('');
  }
}

// ---------------------------------------------------------------------------
// File zip (không nén, Excel đọc được bình thường)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of files) {
    const nameBytes = enc.encode(name);
    const data = typeof content === 'string' ? enc.encode(content) : content;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // tên file UTF-8
    local.setUint16(8, 0, true); // không nén
    local.setUint16(10, 0, true);
    local.setUint16(12, 0x21, true); // 01/01/1980
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, 0, true);
    cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of all) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

export function writeXlsx(sheets) {
  const n = sheets.length;
  const overrides = sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" `
    + 'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('');
  const sheetTags = sheets.map((s, i) => `<sheet name="${escape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('');
  // Excel ghi vùng lọc của mỗi sheet thành một tên ẩn _xlnm._FilterDatabase.
  const filterNames = sheets.map((s, i) => {
    const ref = s.filterRef();
    if (!ref) return '';
    const [a, b] = ref.split(':').map((x) => x.replace(/([A-Z]+)(\d+)/, '$$$1$$$2'));
    return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${escape(s.name.replace(/'/g, "''"))}'!${a}:${b}</definedName>`;
  }).join('');
  const definedNames = filterNames ? `<definedNames>${filterNames}</definedNames>` : '';
  let rels = sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/`
    + `relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('');
  rels += `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/`
    + 'officeDocument/2006/relationships/styles" Target="styles.xml"/>';
  const files = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" '
      + 'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" '
      + 'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + `${overrides}</Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
      + 'relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
      + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<bookViews><workbookView/></bookViews><sheets>${sheetTags}</sheets>${definedNames}</workbook>`],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + `${rels}</Relationships>`],
    ['xl/styles.xml', STYLES_XML],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, s.xml()]),
  ];
  return zip(files);
}

// ---------------------------------------------------------------------------
// Nội dung các sheet
// ---------------------------------------------------------------------------
const usage = (o, n) => (o === null || o === undefined || n === null || n === undefined ? null : n - o);
const RESIDENCE_LABELS = { '': 'Chưa đăng ký', submitted: 'Đã nộp hồ sơ', registered: 'Đã đăng ký' };

const periodLabel = (p) => {
  const [y, m] = p.split('-');
  return `${m}/${y}`;
};

/** state: kết quả computeState + properties (cài đặt đã ghép). now: 'dd/mm/yyyy HH:MM' của lúc xuất. */
export function buildSheets(state, now) {
  const props = new Map((state.properties || []).map((p) => [p.id, p]));
  const rooms = new Map(state.rooms.map((r) => [r.id, r]));
  const tenants = new Map(state.tenants.map((t) => [t.id, t]));
  const { invoices } = state;
  const invoicesById = new Map(invoices.map((i) => [i.id, i]));
  const multi = props.size > 1;

  const roomCode = (id) => (rooms.has(id) ? rooms.get(id).code : '');
  const houseOfRoom = (id) => {
    const r = rooms.get(id);
    const p = r ? props.get(r.property_id) : null;
    return p ? p.name : '';
  };
  const houseOfTx = (t) => {
    if (props.has(t.property_id)) return props.get(t.property_id).name;
    return t.room_id ? houseOfRoom(t.room_id) : 'Chung';
  };
  const H = (values, house) => (multi ? [house, ...values] : values);
  const HC = (columns) => (multi ? [['Nhà', 18, 'text'], ...columns] : columns);
  const tenantName = (id, fallback = '') => (tenants.has(id) ? tenants.get(id).name : fallback);
  const roomSort = (id) => {
    const r = rooms.get(id);
    const p = r ? props.get(r.property_id) : null;
    return [p ? [p.sort, p.id] : [0, 0], roomCode(id)];
  };
  const propsSorted = sortBy([...props.entries()], ([pid, p]) => [p.sort, pid]);

  // ----- Tổng hợp theo tháng -----
  const months = new Map();
  const month = (k) => {
    if (!months.has(k)) months.set(k, { billed: 0, collected: 0, other_in: 0, out: 0 });
    return months.get(k);
  };
  for (const inv of invoices) month(inv.period).billed += inv.total;
  for (const p of state.payments) month(p.date.slice(0, 7)).collected += p.amount;
  for (const t of state.transactions) month(t.date.slice(0, 7))[t.type === 'thu' ? 'other_in' : 'out'] += t.amount;
  const summary = new Sheet('Tổng hợp', [['Tháng', 12, 'month'], ['Tiền hoá đơn phát sinh', 20, 'money'],
    ['Đã thu tiền phòng', 18, 'money'], ['Thu khác', 14, 'money'], ['Tổng thu', 16, 'money'],
    ['Tổng chi', 16, 'money'], ['Lợi nhuận', 16, 'money']]);
  let totals = [0, 0, 0, 0, 0, 0];
  for (const k of [...months.keys()].sort()) {
    const m = months.get(k);
    const income = m.collected + m.other_in;
    const row = [m.billed, m.collected, m.other_in, income, m.out, income - m.out];
    totals = totals.map((a, i) => a + row[i]);
    summary.add([k, ...row]);
  }
  summary.add(['Tổng cộng', ...totals], true);
  const sheets = [summary];

  // ----- So sánh các nhà -----
  if (multi) {
    const per = new Map([...props.keys()].map((pid) => [pid, { rooms: 0, occupied: 0, billed: 0, collected: 0, other_in: 0, out: 0, due: 0 }]));
    const shared = { other_in: 0, out: 0 };
    const pidOfRoom = (id) => rooms.get(id)?.property_id;
    for (const r of state.rooms) {
      if (per.has(r.property_id)) {
        per.get(r.property_id).rooms += 1;
        per.get(r.property_id).occupied += r.status === 'occupied' ? 1 : 0;
      }
    }
    for (const inv of invoices) {
      const v = per.get(pidOfRoom(inv.room_id));
      if (v) {
        v.billed += inv.total;
        v.due += Math.max(inv.remaining, 0);
      }
    }
    for (const p of state.payments) {
      const v = per.get(pidOfRoom(p.room_id));
      if (v) v.collected += p.amount;
    }
    for (const t of state.transactions) {
      const pid = t.property_id || pidOfRoom(t.room_id);
      const bucket = per.get(pid) || shared;
      bucket[t.type === 'thu' ? 'other_in' : 'out'] += t.amount;
    }
    const cmpSheet = new Sheet('Theo nhà', [['Nhà', 22, 'text'], ['Mã', 8, 'text'], ['Số phòng', 10, 'num'],
      ['Đang có khách', 13, 'num'], ['Tiền hoá đơn phát sinh', 20, 'money'], ['Đã thu tiền phòng', 18, 'money'],
      ['Thu khác', 14, 'money'], ['Tổng chi', 16, 'money'], ['Lợi nhuận', 16, 'money'], ['Còn phải thu', 16, 'money']]);
    for (const [pid, p] of propsSorted) {
      const v = per.get(pid);
      const profit = v.collected + v.other_in - v.out;
      cmpSheet.add([p.name, p.code, v.rooms, v.occupied, v.billed, v.collected, v.other_in, v.out, profit, v.due]);
    }
    if (shared.other_in || shared.out) {
      cmpSheet.add(['Khoản chung', '', null, null, null, null, shared.other_in, shared.out, shared.other_in - shared.out, null]);
    }
    sheets.push(cmpSheet);
  }

  // ----- Phòng -----
  const roomSheet = new Sheet('Phòng', HC([['Mã phòng', 10, 'text'], ['Tên phòng', 14, 'text'], ['Tầng/Khu', 10, 'text'],
    ['Diện tích (m²)', 12, 'num'], ['Giá thuê/tháng', 15, 'money'], ['Trạng thái', 12, 'text'],
    ['Người thuê hiện tại', 26, 'text'], ['Công nợ hiện tại', 16, 'money'], ['Ghi chú', 30, 'text']]), { filter: true });
  for (const r of sortBy(state.rooms, (x) => roomSort(x.id))) {
    const current = r.tenant_ids.filter((i) => tenants.has(i)).map((i) => tenants.get(i));
    const debt = current.reduce((s, t) => s + Math.max(t.balance, 0), 0);
    roomSheet.add(H([r.code, r.name, r.floor, r.area, r.rent, r.status === 'occupied' ? 'Đang thuê' : 'Trống',
      current.map((t) => t.name).join(', '), debt, r.note], houseOfRoom(r.id)));
  }
  sheets.push(roomSheet);

  // ----- Người thuê -----
  const tenantSheet = new Sheet('Người thuê', HC([
    ['Phòng', 8, 'text'], ['Họ và tên', 24, 'text'], ['Số điện thoại', 14, 'text'], ['Email', 22, 'text'],
    ['CCCD/CMND', 15, 'text'], ['Ngày sinh', 12, 'date'], ['Giới tính', 9, 'text'], ['Quê quán / Thường trú', 26, 'text'],
    ['Biển số xe', 14, 'text'],
    ['Số người ở', 10, 'num'], ['Ngày bắt đầu HĐ', 14, 'date'], ['Ngày kết thúc HĐ', 14, 'date'],
    ['Tiền cọc', 13, 'money'], ['Trạng thái', 13, 'text'], ['Ngày trả phòng', 14, 'date'],
    ['Tạm trú', 15, 'text'], ['Hạn tạm trú', 12, 'date'], ['Tổng hoá đơn', 15, 'money'], ['Đã thanh toán', 15, 'money'], ['Công nợ', 13, 'money'], ['Ghi chú', 36, 'text']]), { filter: true });
  for (const t of sortBy(state.tenants, (x) => [x.status !== 'active' ? 1 : 0, roomSort(x.room_id)])) {
    tenantSheet.add(H([roomCode(t.room_id), t.name, t.phone, t.email || '', t.id_number, t.birth_date, t.gender || '',
      t.hometown, t.vehicle, t.occupants, t.start_date, t.end_date, t.deposit,
      t.status === 'active' ? 'Đang ở' : 'Đã trả phòng', t.move_out_date,
      RESIDENCE_LABELS[t.residence_status || ''] || '', t.residence_until || null,
      t.billed, t.paid, t.balance, t.note], houseOfRoom(t.room_id)));
  }
  sheets.push(tenantSheet);

  // ----- Hoá đơn -----
  const invSheet = new Sheet('Hoá đơn', HC([
    ['Kỳ', 9, 'month'], ['Ngày lập', 12, 'date'], ['Phòng', 8, 'text'], ['Người thuê', 22, 'text'],
    ['Điện cũ', 9, 'num'], ['Điện mới', 9, 'num'], ['Điện tiêu thụ (kWh)', 11, 'num'],
    ['Đơn giá điện', 11, 'money'], ['Tiền điện', 12, 'money'], ['Nước cũ', 9, 'num'], ['Nước mới', 9, 'num'],
    ['Nước tiêu thụ (m³)', 11, 'num'], ['Đơn giá nước', 11, 'money'], ['Tiền nước', 12, 'money'],
    ['Tiền phòng', 13, 'money'], ['Phí dịch vụ', 12, 'money'], ['Chi tiết phí', 28, 'text'],
    ['Giảm trừ / Phụ thu', 13, 'money'], ['Làm tròn', 10, 'money'], ['Tổng cộng', 14, 'money'],
    ['Đã thu', 14, 'money'], ['Còn lại', 13, 'money'], ['Trạng thái', 13, 'text'], ['Ghi chú', 34, 'text']]), { filter: true });
  for (const inv of sortBy(invoices, (i) => [i.period, roomSort(i.room_id), i.id])) {
    const feeDetail = (inv.fees || []).map((f) => `${f.name} ${f.amount < 0 ? `-${thousands(-f.amount)}` : thousands(f.amount)}`).join(', ');
    // Bỏ phần trùng (dữ liệu nhập từ Excel hay có ghi chú tiền phòng giống hệt ghi chú hoá đơn).
    const note = [...new Set([inv.rent_note, inv.adjust_note, inv.note].filter((x) => x))].join('; ');
    invSheet.add(H([inv.period, inv.issue_date, roomCode(inv.room_id), tenantName(inv.tenant_id, inv.tenant_name),
      inv.elec_old, inv.elec_new, usage(inv.elec_old, inv.elec_new), inv.elec_price, inv.elec_amount,
      inv.water_old, inv.water_new, usage(inv.water_old, inv.water_new), inv.water_price, inv.water_amount,
      inv.rent, inv.fees_amount, feeDetail, inv.adjust || null, inv.rounding || null,
      inv.total, inv.paid, inv.remaining, STATUS_LABEL[inv.status] || '', note], houseOfRoom(inv.room_id)));
  }
  sheets.push(invSheet);

  // ----- Thanh toán -----
  const paySheet = new Sheet('Thanh toán', HC([['Ngày', 12, 'date'], ['Phòng', 8, 'text'], ['Người thuê', 24, 'text'],
    ['Kỳ hoá đơn', 11, 'month'], ['Số tiền', 14, 'money'], ['Hình thức', 14, 'text'], ['Ghi chú', 36, 'text']]), { filter: true });
  for (const p of sortBy(state.payments, (x) => [x.date, x.id])) {
    const inv = invoicesById.get(p.invoice_id);
    paySheet.add(H([p.date, roomCode(p.room_id), tenantName(p.tenant_id), inv ? inv.period : '',
      p.amount, p.method, p.note], houseOfRoom(p.room_id)));
  }
  sheets.push(paySheet);

  // ----- Thu chi (gồm cả tiền phòng đã thu) -----
  const ledger = new Sheet('Thu chi', HC([['Ngày', 12, 'date'], ['Loại', 7, 'text'], ['Danh mục', 16, 'text'],
    ['Nội dung', 40, 'text'], ['Phòng', 8, 'text'], ['Số tiền', 14, 'money'], ['Ghi chú', 30, 'text'], ['Nguồn', 14, 'text']]), { filter: true });
  const entries = [];
  for (const t of state.transactions) {
    entries.push([t.date, 0, t.id, H([t.type === 'thu' ? 'Thu' : 'Chi', t.category, t.content, roomCode(t.room_id),
      t.amount, t.note, 'Sổ thu chi'], houseOfTx(t))]);
  }
  for (const p of state.payments) {
    const inv = invoicesById.get(p.invoice_id);
    let content = `Thu tiền phòng ${roomCode(p.room_id)}`;
    if (inv) content += ` - tháng ${periodLabel(inv.period)}`;
    if (p.method) content += ` (${p.method})`;
    entries.push([p.date, 1, p.id, H(['Thu', 'Tiền phòng', content, roomCode(p.room_id), p.amount, p.note, 'Hoá đơn'],
      houseOfRoom(p.room_id))]);
  }
  for (const [date, , , values] of sortBy(entries, (e) => [e[0], e[1], e[2]])) {
    ledger.add(multi ? [values[0], date, ...values.slice(1)] : [date, ...values]);
  }
  sheets.push(ledger);

  // ----- Cài đặt -----
  const cfg = new Sheet('Cài đặt', [['Thông số', 34, 'text'], ['Giá trị', 40, 'text']]);
  propsSorted.forEach(([, p], i) => {
    const st = p.settings;
    const { prices, bank } = st;
    if (i) cfg.add(['', '']);
    cfg.add(['Tên nhà trọ', p.name], multi);
    if (multi) cfg.add(['Mã nhà', p.code]);
    cfg.add(['Địa chỉ', fullAddress(p)]);
    cfg.add(['Số điện thoại', p.phone]);
    cfg.add(['Đơn giá điện (đ/kWh)', thousands(prices.electricity ?? 0)]);
    cfg.add(['Đơn giá nước (đ/m³)', thousands(prices.water ?? 0)]);
    for (const sv of st.services || []) {
      const unit = sv.per === 'person' ? 'người' : 'phòng';
      cfg.add([`Phí ${sv.name} (đ/${unit}/tháng)`, thousands(sv.price ?? 0)]);
    }
    cfg.add(['Ngân hàng', bank.bank_name ?? null]);
    cfg.add(['Số tài khoản', bank.account ?? null]);
    cfg.add(['Chủ tài khoản', bank.holder ?? null]);
  });
  cfg.add(['Ngày xuất file', now]);
  sheets.push(cfg);
  return sheets;
}

export function buildWorkbook(state, now) {
  return writeXlsx(buildSheets(state, now));
}
