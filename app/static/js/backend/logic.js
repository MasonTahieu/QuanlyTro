// Nghiệp vụ: kiểm tra dữ liệu, tính tiền hoá đơn, phân bổ thanh toán và công nợ.
// Viết lại từ app/logic.py; kết quả phải giống hệt bản Python (xem test/logic-diff.test.js).

export const ROUNDING_MODES = ['none', 'down1000', 'nearest1000', 'up1000'];
export const PAYMENT_METHODS = ['Tiền mặt', 'Chuyển khoản', 'Trừ cọc', 'Khác', ''];

export class ApiError extends Error {
  constructor(status, message, extra = null) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// ---------------------------------------------------------------------------
// Tiện ích giống Python
// ---------------------------------------------------------------------------

// Cắt chuỗi theo số ký tự (như Python), không cắt đôi ký tự ngoài BMP.
function sliceChars(s, n) {
  if (s.length <= n) return s;
  return Array.from(s).slice(0, n).join('');
}

// str() của Python cho các kiểu hay gặp.
export function pyStr(value) {
  if (value === true) return 'True';
  if (value === false) return 'False';
  if (value === null || value === undefined) return 'None';
  return String(value);
}

const FLOAT_RE = /^[+-]?(?:\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?$/;
const NONFINITE_RE = /^[+-]?(?:inf|infinity|nan)$/i;

// float() của Python: trả về số, hoặc null nếu không đọc được.
function pyFloat(value) {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (NONFINITE_RE.test(s)) return NaN;
  if (!FLOAT_RE.test(s)) return null;
  return Number(s.replace(/_/g, ''));
}

// round(x, nd) của Python: làm tròn đúng giá trị nhị phân, trường hợp đúng nửa thì về số chẵn.
export function pyRound(x, nd) {
  if (!Number.isFinite(x)) return x;
  const exact = x.toFixed(Math.min(100, nd + 60));
  const dot = exact.indexOf('.');
  const rest = exact.slice(dot + 1 + nd);
  if (/^50*$/.test(rest)) {
    const kept = exact.slice(0, dot + 1 + nd);
    const lastDigit = Number(kept[kept.length - 1]);
    let t = Number(kept);
    if (lastDigit % 2 === 1) t += (x < 0 ? -1 : 1) * 10 ** -nd;
    return Number(t.toFixed(nd));
  }
  return Number(x.toFixed(nd));
}

// Định dạng '{:g}' của Python (6 chữ số có nghĩa).
export function formatG(x, precision = 6) {
  if (x === 0) return Object.is(x, -0) ? '-0' : '0';
  if (!Number.isFinite(x)) return Number.isNaN(x) ? 'nan' : (x > 0 ? 'inf' : '-inf');
  const [mant, expStr] = x.toExponential(precision - 1).split('e');
  const exp = Number(expStr);
  const strip = (s) => (s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s);
  if (exp >= -4 && exp < precision) {
    return strip(x.toFixed(Math.max(0, precision - 1 - exp)));
  }
  const sign = exp < 0 ? '-' : '+';
  return `${strip(mant)}e${sign}${String(Math.abs(exp)).padStart(2, '0')}`;
}

// Số nguyên in đủ chữ số như Python (String(1e21) của JS cho ra '1e+21').
const intStr = (n) => BigInt(n).toString();

function groupThousands(n) {
  const neg = n < 0;
  const digits = intStr(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + digits;
}

// ---------------------------------------------------------------------------
// Kiểm tra & chuẩn hoá dữ liệu đầu vào
// ---------------------------------------------------------------------------

export function text(value, maxlen = 500) {
  if (value === null || value === undefined) return '';
  return sliceChars(pyStr(value).trim(), maxlen);
}

function isBlank(value) {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

export function integer(value, field, { required = false, minimum = null, def = null, max = 100_000_000_000 } = {}) {
  if (isBlank(value)) {
    if (required) throw new ApiError(400, `Vui lòng nhập ${field}.`);
    return def;
  }
  if (typeof value === 'boolean') throw new ApiError(400, `${field} không hợp lệ.`);
  const number = pyFloat(value);
  if (number === null || !Number.isFinite(number)) throw new ApiError(400, `${field} không hợp lệ.`);
  const n = Math.floor(number + 0.5);
  if (minimum !== null && n < minimum) {
    throw new ApiError(400, `${field} không được nhỏ hơn ${groupThousands(minimum)}.`.replaceAll(',', '.'));
  }
  if (Math.abs(n) > max) throw new ApiError(400, `${field} quá lớn.`);
  return n;
}

/**
 * Mã (id) của một bản ghi. App mới tạo mã theo thời gian (Date.now() * 1000 + số ngẫu nhiên, khoảng 1,8e15),
 * lớn hơn giới hạn 100 tỷ của số tiền, nên mã có giới hạn riêng: số nguyên an toàn của JavaScript.
 */
export function ident(value, field, opts = {}) {
  return integer(value, field, { ...opts, max: Number.MAX_SAFE_INTEGER });
}

export function real(value, field, { minimum = null } = {}) {
  if (isBlank(value)) return null;
  if (typeof value === 'boolean') throw new ApiError(400, `${field} không hợp lệ.`);
  const number = pyFloat(value);
  if (number === null || !Number.isFinite(number)) throw new ApiError(400, `${field} không hợp lệ.`);
  if (minimum !== null && number < minimum) throw new ApiError(400, `${field} không được nhỏ hơn ${minimum}.`);
  return pyRound(number, 3);
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function validDate(y, m, d) {
  if (y < 1 || m < 1 || m > 12 || d < 1) return false;
  const days = [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return d <= days[m - 1];
}

export function dateStr(value, field, { required = false } = {}) {
  if (value === null || value === undefined || pyStr(value).trim() === '') {
    if (required) throw new ApiError(400, `Vui lòng nhập ${field}.`);
    return null;
  }
  const s = sliceChars(pyStr(value).trim(), 10);
  const m = DATE_RE.exec(s);
  if (!m || !validDate(Number(m[1]), Number(m[2]), Number(m[3]))) {
    throw new ApiError(400, `${field} không hợp lệ.`);
  }
  return s;
}

const PERIOD_RE = /^(\d{4})-(\d{2})$/;

export function periodStr(value, field = 'kỳ hoá đơn') {
  const s = (value ? pyStr(value) : '').trim();
  const m = PERIOD_RE.exec(s);
  if (!m || !(Number(m[2]) >= 1 && Number(m[2]) <= 12)) {
    throw new ApiError(400, `${field} không hợp lệ (định dạng YYYY-MM).`);
  }
  return m[0];
}

export function periodLabel(period) {
  const [year, month] = period.split('-');
  return `${month}/${year}`;
}

// ---------------------------------------------------------------------------
// Tính tiền hoá đơn
// ---------------------------------------------------------------------------

export function halfUp(x) {
  return Math.floor(x + 0.5);
}

export function usage(oldValue, newValue) {
  if (oldValue === null || oldValue === undefined || newValue === null || newValue === undefined) return 0;
  return newValue - oldValue;
}

export function applyRounding(amount, mode) {
  if (mode === 'down1000') return Math.floor(amount / 1000) * 1000;
  if (mode === 'up1000') return -Math.floor(-amount / 1000) * 1000;
  if (mode === 'nearest1000') return halfUp(amount / 1000) * 1000;
  return amount;
}

export function calcInvoice(inv, roundingMode = 'none') {
  const elecAmount = halfUp(usage(inv.elec_old, inv.elec_new) * inv.elec_price);
  const waterAmount = halfUp(usage(inv.water_old, inv.water_new) * inv.water_price);
  const feesAmount = inv.fees.reduce((sum, f) => sum + Math.trunc(Number(f.amount)), 0);
  const subtotal = inv.rent + elecAmount + waterAmount + feesAmount + inv.adjust;
  const total = applyRounding(subtotal, roundingMode);
  return {
    elec_amount: elecAmount,
    water_amount: waterAmount,
    fees_amount: feesAmount,
    rounding: total - subtotal,
    total,
  };
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function normalizeFees(raw) {
  if (raw === null || raw === undefined) return [];
  if (!Array.isArray(raw)) throw new ApiError(400, 'Danh sách phí không hợp lệ.');
  if (raw.length > 30) throw new ApiError(400, 'Quá nhiều dòng phí.');
  const fees = [];
  for (const item of raw) {
    if (!isPlainObject(item)) throw new ApiError(400, 'Dòng phí không hợp lệ.');
    const name = text(item.name, 100);
    const amount = integer(item.amount, `số tiền phí "${name || '?'}"`, { def: 0 });
    if (!name && !amount) continue;
    if (!name) throw new ApiError(400, 'Vui lòng nhập tên cho từng khoản phí.');
    fees.push({ name, amount, detail: text(item.detail, 200) });
  }
  return fees;
}

export function fmtNum(x) {
  if (x === null || x === undefined) return '';
  if (Number.isInteger(Number(x))) return intStr(Number(x));
  return formatG(Number(x));
}

export function fmtMoney(n) {
  return groupThousands(Math.trunc(Number(n))).replaceAll(',', '.');
}

export function money(n) {
  return `${fmtMoney(n)} đ`;
}

export function checkReadings(oldValue, newValue, label) {
  if (oldValue !== null && oldValue !== undefined && newValue !== null && newValue !== undefined && newValue < oldValue) {
    throw new ApiError(400, `Chỉ số ${label} mới (${fmtNum(newValue)}) nhỏ hơn chỉ số cũ (${fmtNum(oldValue)}).`);
  }
}

// ---------------------------------------------------------------------------
// Trạng thái tổng hợp (phân bổ thanh toán theo FIFO cho từng người thuê)
// ---------------------------------------------------------------------------

export function accountKey(tenantId, roomId) {
  return tenantId ? `t:${tenantId}` : `r:${roomId}`;
}

// So sánh như COLLATE NOCASE của SQLite: chỉ gộp hoa thường cho chữ ASCII.
const nocase = (s) => String(s ?? '').replace(/[A-Z]/g, (c) => c.toLowerCase());
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function sortRooms(rooms) {
  return rooms.sort((a, b) => cmp(nocase(a.code), nocase(b.code)) || cmp(a.id, b.id));
}

// rows: { rooms, tenants, invoices, payments, transactions } — mỗi phần là mảng bản ghi (đã bỏ bản đã xoá).
// Không sửa dữ liệu đầu vào; trả về bản sao có thêm các trường tính toán, thứ tự như app Python.
export function computeState(rows) {
  const rooms = sortRooms(rows.rooms.map((r) => ({ ...r })));
  const tenants = rows.tenants.map((t) => ({ ...t })).sort((a, b) => cmp(a.id, b.id));
  const invoices = rows.invoices.map((i) => ({ ...i }))
    .sort((a, b) => cmp(a.period, b.period) || cmp(a.issue_date, b.issue_date) || cmp(a.id, b.id));
  const payments = rows.payments.map((p) => ({ ...p }))
    .sort((a, b) => cmp(a.date, b.date) || cmp(a.id, b.id));
  const transactions = rows.transactions.map((t) => ({ ...t }))
    .sort((a, b) => cmp(a.date, b.date) || cmp(a.id, b.id));

  for (const inv of invoices) {
    if (!Array.isArray(inv.fees)) inv.fees = [];
  }

  // Mỗi tài khoản (người thuê, hoặc phòng nếu không có người thuê) có một hàng đợi các lần thu
  // theo ngày. Tiền được trừ vào hoá đơn cũ nhất trước.
  const queues = new Map();
  const heads = new Map();
  const paidSum = new Map();
  const add = (map, key, n) => map.set(key, (map.get(key) || 0) + n);
  for (const p of payments) {
    const key = accountKey(p.tenant_id, p.room_id);
    p.allocs = [];
    p.unapplied = p.amount;
    if (!queues.has(key)) queues.set(key, []);
    queues.get(key).push(p);
    add(paidSum, key, p.amount);
  }

  const billed = new Map();
  const debtBefore = new Map();
  const invoiceCount = new Map();
  for (const inv of invoices) {
    const key = accountKey(inv.tenant_id, inv.room_id);
    const total = inv.total;
    let need = Math.max(total, 0);
    inv.allocs = [];
    const queue = queues.get(key) || [];
    let head = heads.get(key) || 0;
    while (need > 0 && head < queue.length) {
      const p = queue[head];
      const take = Math.min(need, p.unapplied);
      p.unapplied -= take;
      need -= take;
      p.allocs.push([inv.id, take]);
      inv.allocs.push([p.id, take]);
      if (p.unapplied <= 0) head += 1;
    }
    heads.set(key, head);
    const alloc = Math.max(total, 0) - need;
    inv.paid = alloc;
    inv.remaining = total - alloc;
    inv.prev_debt = debtBefore.get(key) || 0;
    inv.due = inv.remaining + inv.prev_debt;
    add(debtBefore, key, inv.remaining);
    if (inv.remaining <= 0) inv.status = 'paid';
    else if (alloc > 0) inv.status = 'partial';
    else inv.status = 'unpaid';
    add(billed, key, total);
    add(invoiceCount, key, 1);
  }

  for (const t of tenants) {
    const key = `t:${t.id}`;
    t.billed = billed.get(key) || 0;
    t.paid = paidSum.get(key) || 0;
    t.balance = t.billed - t.paid; // > 0: còn nợ, < 0: trả dư
    t.invoice_count = invoiceCount.get(key) || 0;
  }

  const activeByRoom = new Map();
  for (const t of tenants) {
    if (t.status === 'active') {
      if (!activeByRoom.has(t.room_id)) activeByRoom.set(t.room_id, []);
      activeByRoom.get(t.room_id).push(t.id);
    }
  }
  for (const room of rooms) {
    room.tenant_ids = activeByRoom.get(room.id) || [];
    room.status = room.tenant_ids.length ? 'occupied' : 'vacant';
    const key = `r:${room.id}`;
    room.orphan_balance = (billed.get(key) || 0) - (paidSum.get(key) || 0);
  }

  return { rooms, tenants, invoices, payments, transactions };
}

export function tenantBalance(invoices, payments, tenantId) {
  let s = 0;
  for (const i of invoices) if (i.tenant_id === tenantId) s += i.total;
  for (const p of payments) if (p.tenant_id === tenantId) s -= p.amount;
  return s;
}
