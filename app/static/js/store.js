// Dữ liệu dùng chung cho mọi màn hình + các hàm tra cứu.
//
// Quản lý nhiều nhà: `store.data.all` giữ toàn bộ dữ liệu; `store.data.rooms`, `.tenants`,
// `.invoices`, `.payments`, `.transactions` chỉ gồm dữ liệu của nhà đang chọn ("phạm vi").
// Phạm vi là một nhà, hoặc "all" = tất cả các nhà đang dùng.
import { api } from './api.js';
import { daysBetween, groupBy, sum, todayISO } from './util.js';
import { APP_VERSION } from './version.js';

const SCOPE_KEY = 'nt_scope';

export const store = {
  data: null,

  async load() {
    const data = await api.get('/api/state');
    const server = String(data?.meta?.version || '0');
    if (server !== APP_VERSION) {
      // Giao diện và app đang chạy khác phiên bản: dừng lại, không vẽ dữ liệu theo cấu trúc sai.
      hooks.versionMismatch(server);
      const err = new Error('Giao diện và app đang chạy khác phiên bản.');
      err.versionMismatch = server;
      throw err;
    }
    this.data = data;
    index(data);
    return data;
  },
};

function readScope() {
  try { return localStorage.getItem(SCOPE_KEY); } catch { return null; }
}
function writeScope(v) {
  try { localStorage.setItem(SCOPE_KEY, String(v)); } catch { /* chế độ riêng tư: bỏ qua */ }
}

function index(d) {
  d.properties = (d.properties || []).slice().sort((a, b) => (b.active - a.active) || (a.sort - b.sort) || (a.id - b.id));
  d.propertyById = new Map(d.properties.map((p) => [p.id, p]));
  const order = new Map(d.properties.map((p, i) => [p.id, i]));
  d.rooms.sort((a, b) => ((order.get(a.property_id) ?? 0) - (order.get(b.property_id) ?? 0))
    || a.code.localeCompare(b.code, 'vi', { numeric: true }));
  d.all = { rooms: d.rooms, tenants: d.tenants, invoices: d.invoices, payments: d.payments, transactions: d.transactions };
  d.roomById = new Map(d.all.rooms.map((r) => [r.id, r]));
  d.tenantById = new Map(d.all.tenants.map((t) => [t.id, t]));
  d.invoiceById = new Map(d.all.invoices.map((i) => [i.id, i]));
  d.invoicesByRoom = groupBy(d.all.invoices, 'room_id');
  d.invoicesByTenant = groupBy(d.all.invoices, 'tenant_id');
  d.paymentById = new Map(d.all.payments.map((p) => [p.id, p]));
  d.paymentsByInvoice = groupBy(d.all.payments, 'invoice_id');
  d.paymentsByTenant = groupBy(d.all.payments, 'tenant_id');
  applyScope(d);
}

function resolveScope(d) {
  const active = d.properties.filter((p) => p.active);
  const raw = readScope();
  if (raw === 'all' && d.properties.length > 1) return 'all';
  const id = Number(raw);
  if (raw && raw !== 'all' && d.propertyById.has(id)) return id;
  if (active.length > 1) return 'all';
  return (active[0] || d.properties[0])?.id ?? null;
}

function applyScope(d) {
  const sc = resolveScope(d);
  d.scope = sc;
  const all = sc === 'all';
  const pids = new Set(all ? d.properties.filter((p) => p.active).map((p) => p.id) : [sc]);
  const roomIds = new Set(d.all.rooms.filter((r) => pids.has(r.property_id)).map((r) => r.id));
  // Xem tất cả: phòng của nhà đã ngừng dùng được ẩn, nhưng lịch sử thu chi của nhà đó vẫn được tính.
  const inHistory = all ? () => true : (roomId) => roomIds.has(roomId);
  d.rooms = d.all.rooms.filter((r) => roomIds.has(r.id));
  d.tenants = d.all.tenants.filter((t) => inHistory(t.room_id));
  d.invoices = d.all.invoices.filter((i) => inHistory(i.room_id));
  d.payments = d.all.payments.filter((p) => inHistory(p.room_id));
  d.transactions = all ? d.all.transactions
    : d.all.transactions.filter((t) => pids.has(t.property_id) || (t.room_id && roomIds.has(t.room_id)));
  d.activeTenants = d.tenants.filter((t) => t.status === 'active');
}

/** app.js gán hàm vẽ lại màn hình hiện tại vào đây. */
export const hooks = { rerender: () => {}, chrome: () => {}, versionMismatch: () => {} };

/** Tải lại dữ liệu từ máy chủ rồi vẽ lại màn hình. */
export async function refresh() {
  await store.load();
  hooks.rerender();
  hooks.chrome();
}

export const S = () => store.data;
export const room = (id) => store.data.roomById.get(id);
export const tenant = (id) => store.data.tenantById.get(id);
export const invoice = (id) => store.data.invoiceById.get(id);

// ----- Người đang dùng app -----
/** Người đang dùng: { id, name, role: 'owner' | 'manager', property_ids, username }. */
export const me = () => store.data?.meta?.user || { id: null, name: 'Chủ nhà', role: 'owner' };
/** Chủ nhà (dùng trên máy chạy app hoặc đăng nhập bằng mã PIN). */
export const isOwner = () => me().role !== 'manager';
/** Người quản lý chỉ sửa được khoản do chính mình ghi; chủ nhà sửa được mọi khoản. */
export const canEdit = (createdBy) => isOwner() || (createdBy != null && createdBy === me().id);
/** Có người quản lý nào không (để hiện tên người thu, người ghi). */
export const hasPeople = () => (store.data?.people || []).length > 0;
/** Tên người đã ghi một khoản (created_by = null là chủ nhà). */
export function personName(userId) {
  if (userId == null) return 'Chủ nhà';
  return (store.data.people || []).find((u) => u.id === userId)?.name || 'Người quản lý';
}

// ----- Nhà trọ và phạm vi đang xem -----
export const property = (id) => store.data.propertyById.get(id);
export const activeProps = () => store.data.properties.filter((p) => p.active);
/** Có từ hai nhà trở lên (kể cả nhà đã ngừng dùng): hiện nút đổi nhà và mục "Tất cả nhà". */
export const multi = () => store.data.properties.length > 1;
export const scope = () => store.data.scope;
export const isAll = () => store.data.scope === 'all';
/** Nhà đang xem (null nếu đang xem tất cả). */
export const currentProp = () => (isAll() ? null : property(store.data.scope) || null);
export const roomProp = (roomId) => property(room(roomId)?.property_id) || null;
export const propSettings = (propertyId) => property(propertyId)?.settings || {};
export const roomSettings = (roomId) => roomProp(roomId)?.settings || {};

/** Đổi nhà đang xem rồi vẽ lại. */
export function setScope(value) {
  writeScope(value);
  applyScope(store.data);
  hooks.rerender();
  hooks.chrome();
}

/** Tên nhà kèm chữ "nhà" nếu tên chưa có: "nhà Hoa Mai Homes", "Nhà Cầu Giấy". */
export function houseName(p, { cap = false } = {}) {
  const n = p?.name || '';
  if (/^nhà(\s|$)/iu.test(n)) return n;
  return `${cap ? 'Nhà' : 'nhà'} ${n}`;
}

/** Tên phạm vi đang xem. */
export function scopeName() {
  const p = currentProp();
  if (p) return p.name;
  return isAll() ? 'Tất cả nhà' : 'Nhà trọ';
}

/** Có cần ghi kèm mã nhà khi hiện mã phòng không (đang xem nhiều nhà cùng lúc). */
export const showHouse = () => isAll() && multi();

/** Mã phòng để hiện: thêm mã nhà phía trước khi đang xem tất cả các nhà, VD "VP P01". */
export function roomLabel(roomOrId) {
  const r = typeof roomOrId === 'object' && roomOrId ? roomOrId : room(roomOrId);
  if (!r) return '';
  if (!showHouse()) return r.code;
  return `${property(r.property_id)?.code || ''} ${r.code}`.trim();
}

/** Nhà mặc định cho phòng / khoản mới: nhà đang xem, hoặc nhà đầu tiên. */
export function defaultPropertyId() {
  return currentProp()?.id ?? activeProps()[0]?.id ?? store.data.properties[0]?.id ?? null;
}

export function roomTenants(roomId) {
  return store.data.all.tenants.filter((t) => t.status === 'active' && t.room_id === roomId);
}
export function mainTenant(roomId) {
  return roomTenants(roomId)[0] || null;
}
export function roomInvoices(roomId) {
  return store.data.invoicesByRoom.get(roomId) || [];
}
/** Chỉ số điện nước đã lưu nhưng chưa lập hoá đơn của phòng trong kỳ (ghi trên máy nào cũng thấy), hoặc null. */
export function savedReading(period, roomId) {
  return (store.data.readings || []).find((x) => x.period === period && x.room_id === roomId) || null;
}
export function tenantInvoices(tenantId) {
  return store.data.invoicesByTenant.get(tenantId) || [];
}
/**
 * Các lần thu của một hoá đơn. Tiền khách trả được trừ vào kỳ cũ nhất trước, nên một lần thu
 * có thể chia cho nhiều hoá đơn. Mỗi phần tử là lần thu kèm `applied` = phần trừ vào hoá đơn này
 * (0 nếu lần thu được ghi ở hoá đơn này nhưng đã trừ hết vào kỳ khác).
 */
export function invoicePayments(invoiceId) {
  const d = store.data;
  const inv = d.invoiceById.get(invoiceId);
  if (!inv) return [];
  const out = new Map();
  for (const [pid, amount] of inv.allocs || []) {
    const p = d.paymentById.get(pid);
    if (p) out.set(pid, { ...p, applied: amount });
  }
  for (const p of d.paymentsByInvoice.get(invoiceId) || []) {
    if (!out.has(p.id)) out.set(p.id, { ...p, applied: 0 });
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}
/** Ngày của lần thu gần nhất có trừ tiền vào hoá đơn (dùng cho dấu "Đã thu"). */
export function paidDate(inv) {
  const pays = invoicePayments(inv.id).filter((p) => p.applied > 0);
  return pays.length ? pays[pays.length - 1].date : null;
}
/** Số người ở của phòng = cộng "số người ở" của mọi hồ sơ đang thuê trong phòng. */
export function roomOccupants(roomId) {
  return sum(roomTenants(roomId), (t) => t.occupants || 1);
}
/**
 * Số người dùng cho hoá đơn kỳ `period`: cả phòng nếu người thuê của hoá đơn còn ở phòng đó
 * (không tính người vào ở sau kỳ này), ngược lại là số người của chính người thuê đó.
 */
export function invoiceOccupants(roomId, tenantId, period = null) {
  const t = tenantId ? store.data.tenantById.get(tenantId) : null;
  const last = period ? `${period}-31` : null;
  const living = roomTenants(roomId).filter((x) => !last || !x.start_date || x.start_date <= last);
  if (t && t.status === 'active' && t.room_id === roomId) return sum(living, (x) => x.occupants || 1) || t.occupants || 1;
  if (t) return t.occupants || 1;
  return sum(living, (x) => x.occupants || 1) || null;
}
/** Công nợ hiện tại của phòng (người đang thuê). */
export function roomDebt(roomId) {
  return sum(roomTenants(roomId), (t) => Math.max(t.balance, 0));
}

function invKey(inv) {
  return `${inv.period}|${inv.issue_date}|${String(inv.id ?? 9e9).padStart(10, '0')}`;
}

/** Chỉ số điện/nước cũ cho hoá đơn mới (hoặc đang sửa) của phòng. */
export function previousReadings(roomId, period, editing = null) {
  const r = room(roomId);
  const list = roomInvoices(roomId)
    .filter((i) => (editing ? i.id !== editing.id && invKey(i) < invKey(editing) : i.period <= period))
    .sort((a, b) => (invKey(a) < invKey(b) ? -1 : 1));
  let elec = r?.elec_start ?? null;
  let water = r?.water_start ?? null;
  for (const inv of list) {
    if (inv.elec_new !== null && inv.elec_new !== undefined) elec = inv.elec_new;
    if (inv.water_new !== null && inv.water_new !== undefined) water = inv.water_new;
  }
  return { elec, water };
}

/** Các khoản phí dịch vụ mặc định của phòng theo cài đặt của nhà chứa phòng đó. */
export function defaultFees(roomId, occupants = 1) {
  const r = room(roomId);
  const services = roomSettings(roomId).services || [];
  const enabled = r?.services ? services.filter((s) => r.services.includes(s.id)) : services;
  return enabled.map((s) => {
    const qty = s.per === 'person' ? Math.max(1, occupants || 1) : 1;
    return {
      name: s.name,
      amount: s.price * qty,
      detail: s.per === 'person' ? `${qty} người` : '',
    };
  });
}

export function contractState(t) {
  if (!t || t.status !== 'active' || !t.end_date) return null;
  const days = daysBetween(todayISO(), t.end_date);
  const warnDays = store.data.settings.alerts?.contract_days ?? 30;
  if (days < 0) return { kind: 'expired', days, label: `Hết hạn ${-days} ngày` };
  if (days <= warnDays) return { kind: 'soon', days, label: days === 0 ? 'Hết hạn hôm nay' : `Còn ${days} ngày` };
  return { kind: 'ok', days, label: `Còn ${days} ngày` };
}

export const STATUS = {
  paid: { label: 'Đã thu', cls: 'paid' },
  partial: { label: 'Thu một phần', cls: 'partial' },
  unpaid: { label: 'Chưa thu', cls: 'unpaid' },
};

/** Thay các biến trong mẫu nội dung chuyển khoản. */
export function fillTransferNote(tpl, { house = '', roomCode = '', period = '', tenantName = '' }) {
  return (tpl || '{nha} {phong} T{thang}')
    .replace(/\{nha\}/g, house)
    .replace(/\{phong\}/g, roomCode)
    .replace(/\{thang\}/g, period.slice(5, 7))
    .replace(/\{nam\}/g, period.slice(0, 4))
    .replace(/\{ten\}/g, tenantName)
    .replace(/\s+/g, ' ')
    .trim();
}

export function transferNote(inv) {
  const r = room(inv.room_id);
  return fillTransferNote(roomSettings(inv.room_id).invoice?.transfer_note, {
    house: roomProp(inv.room_id)?.code || '',
    roomCode: r?.code || '',
    period: inv.period,
    tenantName: inv.tenant_name || '',
  });
}
