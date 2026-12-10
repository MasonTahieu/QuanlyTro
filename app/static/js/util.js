// Tiện ích định dạng & xử lý dữ liệu dùng chung.

const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** 1800000 -> "1.800.000" */
export function money(n) {
  const v = Math.round(Number(n) || 0);
  return v < 0 ? `−${nf.format(-v)}` : nf.format(v);
}
/** 1800000 -> "1.800.000 đ" */
export function vnd(n) {
  return `${money(n)} đ`;
}
/** Số chỉ số điện/nước: 12.5 -> "12,5" */
export function num(x) {
  if (x === null || x === undefined || x === '') return '';
  return nf.format(Number(x));
}
/** 23133500 -> "23,1 tr" */
export function compact(n) {
  const v = Number(n) || 0;
  const a = Math.abs(v);
  const fmt = (x) => (Math.round(x * 10) / 10).toString().replace('.', ',');
  if (a >= 1e9) return `${fmt(v / 1e9)} tỷ`;
  if (a >= 1e6) return `${fmt(v / 1e6)} tr`;
  if (a >= 1e3) return `${Math.round(v / 1e3)}k`;
  return String(Math.round(v));
}

export function sum(list, fn = (x) => x) {
  let s = 0;
  for (const item of list) s += Number(fn(item)) || 0;
  return s;
}

export function groupBy(list, key) {
  const map = new Map();
  for (const item of list) {
    const k = typeof key === 'function' ? key(item) : item[key];
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  }
  return map;
}

// ---------------- ngày tháng ----------------
const pad = (n) => String(n).padStart(2, '0');
export function localISO(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const todayISO = () => localISO(new Date());
export const currentPeriod = () => todayISO().slice(0, 7);

export function fmtDate(iso) {
  if (!iso) return '';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}
export function periodLabel(p) {
  if (!p) return '';
  return `${p.slice(5, 7)}/${p.slice(0, 4)}`;
}
export function shiftPeriod(p, delta) {
  let [y, m] = p.split('-').map(Number);
  m += delta;
  while (m > 12) { m -= 12; y += 1; }
  while (m < 1) { m += 12; y -= 1; }
  return `${y}-${pad(m)}`;
}
export function daysBetween(a, b) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}
export function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const target = new Date(y, m - 1 + months, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d, last));
  return localISO(target);
}
export function daysInMonth(period) {
  const [y, m] = period.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}
const WEEKDAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
export function longDate(iso = todayISO()) {
  const [y, m, d] = iso.split('-').map(Number);
  const wd = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${wd}, ${pad(d)}/${pad(m)}/${y}`;
}

export function noAccent(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
}
export function matches(haystack, query) {
  if (!query) return true;
  return noAccent(haystack).toLowerCase().includes(noAccent(query).toLowerCase().trim());
}

// ---------------- nhập liệu ----------------
export function parseMoney(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  const neg = /^[-−]/.test(s);
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return null;
  return (neg ? -1 : 1) * Number(digits);
}
export function parseReading(value) {
  if (value === null || value === undefined) return null;
  let s = String(value).trim().replace(/\s/g, '');
  if (!s) return null;
  // "1.234,5" -> 1234.5 ; "12,5" -> 12.5 ; "12.5" -> 12.5
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** Tự định dạng ô nhập tiền khi gõ: 1800000 -> 1.800.000 */
export function bindMoneyInputs(root) {
  root.querySelectorAll('input[data-money]').forEach((input) => {
    if (input.dataset.bound) return;
    input.dataset.bound = '1';
    input.setAttribute('inputmode', input.hasAttribute('data-negative') ? 'text' : 'numeric');
    input.setAttribute('autocomplete', 'off');
    const allowNeg = input.hasAttribute('data-negative');
    const format = () => {
      const raw = input.value;
      const caret = input.selectionStart ?? raw.length;
      const digitsBefore = raw.slice(0, caret).replace(/[^\d]/g, '').length;
      const neg = allowNeg && /^[-−]/.test(raw.trim());
      const digits = raw.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
      let out = digits ? nf.format(Number(digits.slice(0, 15))) : '';
      if (neg) out = `-${out}`;
      if (out === raw) return;
      input.value = out;
      if (document.activeElement !== input) return;
      let pos = neg ? 1 : 0;
      let count = 0;
      while (pos < out.length && count < digitsBefore) {
        if (/\d/.test(out[pos])) count += 1;
        pos += 1;
      }
      input.setSelectionRange(pos, pos);
    };
    input.addEventListener('input', format);
    format();
  });
}

/** Đọc giá trị form: data-money -> số tiền, data-reading -> số đo, checkbox -> boolean */
export function readForm(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') {
      if (el.dataset.group) {
        out[el.dataset.group] = out[el.dataset.group] || [];
        if (el.checked) out[el.dataset.group].push(el.value);
      } else out[el.name] = el.checked;
    } else if (el.type === 'radio') {
      if (el.checked) out[el.name] = el.value;
    } else if (el.hasAttribute('data-money')) out[el.name] = parseMoney(el.value);
    else if (el.hasAttribute('data-reading')) out[el.name] = parseReading(el.value);
    else if (el.type === 'number') out[el.name] = el.value === '' ? null : Number(el.value);
    else out[el.name] = el.value.trim();
  }
  return out;
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** Đọc số tiền thành chữ (tiếng Việt), ví dụ 2355000 -> "Hai triệu ba trăm năm mươi lăm nghìn đồng" */
export function moneyWords(n) {
  n = Math.round(Math.abs(Number(n) || 0));
  if (n === 0) return 'Không đồng';
  const digits = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
  const readTriple = (num, full) => {
    const h = Math.floor(num / 100), t = Math.floor((num % 100) / 10), u = num % 10;
    const parts = [];
    if (h > 0 || full) parts.push(`${digits[h]} trăm`);
    if (t > 1) {
      parts.push(`${digits[t]} mươi`);
      if (u === 1) parts.push('mốt');
      else if (u === 4) parts.push('tư');
      else if (u === 5) parts.push('lăm');
      else if (u > 0) parts.push(digits[u]);
    } else if (t === 1) {
      parts.push('mười');
      if (u === 5) parts.push('lăm');
      else if (u > 0) parts.push(digits[u]);
    } else if (u > 0) {
      if (h > 0 || full) parts.push('lẻ');
      parts.push(digits[u]);
    }
    return parts.join(' ');
  };
  const units = ['', ' nghìn', ' triệu', ' tỷ'];
  const groups = [];
  let rest = n;
  while (rest > 0) { groups.push(rest % 1000); rest = Math.floor(rest / 1000); }
  const words = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    const full = i < groups.length - 1;
    words.push(readTriple(g, full) + (units[i] || ''));
  }
  const text = words.join(' ').replace(/\s+/g, ' ').trim();
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} đồng`;
}
