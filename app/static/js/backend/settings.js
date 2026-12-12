// Cài đặt mặc định và cách ghép với cài đặt đã lưu (viết lại từ app/db.py).

export const DEFAULT_SETTINGS = {
  categories: ['Tiền phòng', 'Tiền điện nước', 'Tiền cọc', 'Sửa chữa', 'Mua sắm', 'Lương nhân viên', 'Khác'],
  alerts: { contract_days: 30 },
};

export const DEFAULT_TRANSFER_NOTE = '{nha} {phong} T{thang}';

export const DEFAULT_PROPERTY_SETTINGS = {
  prices: { electricity: 3500, water: 15000 },
  services: [
    { id: 'internet', name: 'Internet', price: 25000, per: 'room' },
    { id: 'rac', name: 'Rác', price: 20000, per: 'room' },
  ],
  bank: { bin: '', bank_name: '', account: '', holder: '' },
  invoice: {
    rounding: 'none',
    footer: 'Vui lòng thanh toán trước ngày 15. Xin cảm ơn!',
    show_qr: true,
    transfer_note: DEFAULT_TRANSFER_NOTE,
  },
};

export const PROPERTY_SETTING_KEYS = Object.keys(DEFAULT_PROPERTY_SETTINGS);

const isDict = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => structuredClone(v);

// Ghép cài đặt riêng của một nhà với giá trị mặc định.
export function mergePropertySettings(raw) {
  const result = clone(DEFAULT_PROPERTY_SETTINGS);
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw || '{}');
    } catch {
      raw = {};
    }
  }
  if (!isDict(raw)) return result;
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in result)) continue;
    if (isDict(result[key]) && isDict(value)) Object.assign(result[key], value);
    else if (Array.isArray(result[key]) && Array.isArray(value)) result[key] = value;
  }
  return result;
}

// Cài đặt chung (config/settings) ghép với mặc định.
export function mergeSettings(saved) {
  const result = clone(DEFAULT_SETTINGS);
  if (!isDict(saved)) return result;
  for (const [key, value] of Object.entries(saved)) {
    if (!(key in result)) continue;
    if (isDict(result[key]) && isDict(value)) Object.assign(result[key], value);
    else result[key] = value;
  }
  return result;
}

// Từ chung chung, bỏ qua khi tạo mã ngắn từ tên nhà.
const GENERIC_WORDS = new Set(['nha', 'tro', 'homes', 'home', 'house', 'phong', 'can', 'ho', 'khu', 'cua', 'toi',
  'so', 'hkd', 'kinh', 'doanh']);

export function asciiFold(value) {
  return String(value ?? '').normalize('NFD').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/\p{Mn}/gu, '');
}

// Gợi ý mã ngắn cho nhà từ tên, VD "Hoa Mai Homes" -> "HM", "Nhà 2" -> "N2".
export function codeFromName(name, taken = []) {
  const words = asciiFold(name).toLowerCase().match(/[a-z0-9]+/g) || [];
  const core = words.filter((w) => !GENERIC_WORDS.has(w));
  let base;
  if (!core.length) base = 'N';
  else if (core.length === 1) base = /^\d+$/.test(core[0]) ? core[0] : core[0].slice(0, 3);
  else base = core.slice(0, 3).map((w) => w[0]).join('');
  base = base.toUpperCase().slice(0, 5);
  if (/^\d+$/.test(base)) base = 'N' + base;
  const takenUpper = new Set([...taken].map((t) => String(t).toUpperCase()));
  if (base === 'N' || takenUpper.has(base)) {
    const m = /^(.*?)(\d+)$/.exec(base);
    let prefix;
    let n;
    if (m) {
      prefix = m[1];
      n = Number(m[2]) + 1;
    } else {
      prefix = base;
      n = base === 'N' ? 1 : 2;
    }
    while (takenUpper.has(`${prefix}${n}`)) n += 1;
    base = `${prefix}${n}`;
  }
  return base.slice(0, 6);
}

/** Địa chỉ đầy đủ của nhà: số nhà/đường, phường/xã, tỉnh/thành phố (địa giới 2 cấp từ 2025). */
export function fullAddress(p) {
  return [p?.address, p?.ward, p?.province].map((x) => String(x || '').trim()).filter(Boolean).join(', ');
}
