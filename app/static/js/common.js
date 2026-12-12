// Mẩu giao diện và phép tính dùng chung cho các màn hình.
import {
  S, STATUS, contractState, paidDate, room, roomDebt, roomLabel, roomTenants, savedReading, showHouse,
} from './store.js';
import { icon } from './ui.js';
import { currentPeriod, esc, fmtDate, num, shiftPeriod, vnd } from './util.js';

export function pageHead({ title, sub = '', actions = '', back = null }) {
  return `
    <header class="page-head">
      <div>
        ${back ? `<a class="back-link" href="${back.href}">${icon('left')}${esc(back.label)}</a>` : ''}
        <h1 class="page-title">${esc(title)}</h1>
        ${sub ? `<p class="page-sub">${sub}</p>` : ''}
      </div>
      ${actions ? `<div class="head-actions">${actions}</div>` : ''}
    </header>`;
}

export function emptyState(title, text = '', action = '') {
  return `<div class="empty"><strong>${esc(title)}</strong>${text ? `<p>${text}</p>` : ''}${action}</div>`;
}

export function roomTitle(r) {
  if (!r) return '—';
  return r.name && r.name !== r.code ? `${r.code} – ${r.name}` : r.code;
}

export function statusChip(inv) {
  const s = STATUS[inv.status] || STATUS.unpaid;
  return `<span class="chip ${s.cls}">${s.label}</span>`;
}

export function tenantChip(t) {
  return t.status === 'active'
    ? '<span class="chip pen">Đang thuê</span>'
    : `<span class="chip muted">Đã trả phòng${t.move_out_date ? ` ${fmtDate(t.move_out_date)}` : ''}</span>`;
}

export function contractChip(t) {
  const c = contractState(t);
  if (!c || c.kind === 'ok') return '';
  return `<span class="chip ${c.kind === 'expired' ? 'unpaid' : 'warn'}">${esc(c.label)}</span>`;
}

/** Trạng thái đăng ký tạm trú, dạng chữ ngắn. */
export function residenceText(t) {
  if (t.residence_status === 'registered') {
    return t.residence_until ? `Đã đăng ký đến ${fmtDate(t.residence_until)}` : 'Đã đăng ký';
  }
  if (t.residence_status === 'submitted') {
    return t.residence_date ? `Đã nộp hồ sơ ngày ${fmtDate(t.residence_date)}` : 'Đã nộp hồ sơ';
  }
  return 'Chưa đăng ký';
}

export function balanceHTML(balance) {
  if (balance > 0) return `<span class="due-text">${vnd(balance)}</span>`;
  if (balance < 0) return `<span class="muted">Trả dư ${vnd(-balance)}</span>`;
  return '<span class="faint">Không nợ</span>';
}

/** Số tiêu thụ điện / nước của hoá đơn, dạng chữ. */
export function usage(inv, kind) {
  const o = inv[`${kind}_old`];
  const n = inv[`${kind}_new`];
  if (o === null || o === undefined || n === null || n === undefined) return '—';
  return `${num(n - o)} ${kind === 'elec' ? 'kWh' : 'm³'}`;
}

/** Kỳ hoá đơn mới nhất đã lập (YYYY-MM), hoặc null nếu chưa có. */
export function latestPeriod() {
  let max = null;
  for (const i of S().invoices) if (!max || i.period > max) max = i.period;
  return max;
}

export function invoicesOf(period) {
  return S().invoices.filter((i) => i.period === period);
}

/** Phòng đang có người thuê nhưng chưa có hoá đơn của kỳ. */
export function roomsMissingInvoice(period) {
  const d = S();
  const have = new Set(d.invoices.filter((i) => i.period === period).map((i) => i.room_id));
  const last = `${period}-31`;
  return d.rooms.filter((r) => r.status === 'occupied' && !have.has(r.id)
    && roomTenants(r.id).some((t) => !t.start_date || t.start_date <= last));
}

/** Đã ghi (và lưu) chỉ số điện nước cho bao nhiêu phòng chưa có hoá đơn của kỳ. */
export function readingsProgress(period) {
  const missing = roomsMissingInvoice(period);
  const done = missing.filter((r) => {
    const x = savedReading(period, r.id);
    return Boolean(x && (x.elec_new || x.water_new));
  }).length;
  return { done, total: missing.length };
}

/** Kỳ cần ghi điện nước tiếp theo. */
export function nextPeriodToBill() {
  const latest = latestPeriod();
  if (!latest) return currentPeriod();
  if (roomsMissingInvoice(latest).length) return latest;
  return shiftPeriod(latest, 1);
}

/** Hoá đơn của phòng trong kỳ (ưu tiên hoá đơn của người đang thuê). */
export function roomPeriodInvoice(roomId, period) {
  const list = (S().invoicesByRoom.get(roomId) || []).filter((i) => i.period === period);
  if (!list.length) return null;
  const active = new Set(roomTenants(roomId).map((t) => t.id));
  const mine = list.filter((i) => active.has(i.tenant_id));
  return (mine.length ? mine : list)[(mine.length ? mine : list).length - 1];
}

/** Kỳ cũ nhất còn nợ của những người đang thuê phòng. */
export function oldestUnpaidPeriod(roomId) {
  const ids = new Set(roomTenants(roomId).map((t) => t.id));
  let min = null;
  for (const i of S().invoicesByRoom.get(roomId) || []) {
    if (ids.has(i.tenant_id) && i.remaining > 0 && (!min || i.period < min)) min = i.period;
  }
  return min;
}

export function roomsOwing() {
  return S().rooms.filter((r) => roomDebt(r.id) > 0);
}

export function lastPaymentDate(inv) {
  return paidDate(inv);
}

/** Thứ tự nhà của phòng (theo danh sách nhà), dùng để sắp xếp. */
function houseOrder(roomId) {
  const pid = room(roomId)?.property_id;
  const i = S().properties.findIndex((p) => p.id === pid);
  return i < 0 ? 999 : i;
}

/** Sắp xếp theo nhà rồi theo mã phòng. */
export function byRoomCode(a, b) {
  const ra = room(a.room_id)?.code || '';
  const rb = room(b.room_id)?.code || '';
  return houseOrder(a.room_id) - houseOrder(b.room_id) || ra.localeCompare(rb, 'vi', { numeric: true }) || a.id - b.id;
}

/** Mã nhà dạng thẻ nhỏ, VD [VP]. */
export function houseTag(p) {
  return p ? `<span class="house-tag" title="${esc(p.name)}">${esc(p.code)}</span>` : '';
}

/**
 * Chia danh sách theo nhà (theo thứ tự nhà). `roomIdOf(x)` trả về id phòng của phần tử.
 * Trả về [{ prop, items }], bỏ qua nhà không có phần tử nào.
 */
export function groupByHouse(list, roomIdOf = (x) => x.id) {
  const groups = new Map();
  for (const x of list) {
    const pid = room(roomIdOf(x))?.property_id ?? null;
    if (!groups.has(pid)) groups.set(pid, []);
    groups.get(pid).push(x);
  }
  return S().properties.filter((p) => groups.has(p.id)).map((p) => ({ prop: p, items: groups.get(p.id) }));
}

/** Tiêu đề nhóm của một nhà trong danh sách gộp nhiều nhà. */
export function houseHead(p, note = '', id = '') {
  return `
    <div class="house-head">
      ${houseTag(p)}<h2 class="house-name" ${id ? `id="${id}"` : ''}>${esc(p.name)}</h2>
      ${p.active ? '' : '<span class="chip muted">Đã ngừng dùng</span>'}
      ${note ? `<span class="section-note">${note}</span>` : ''}
    </div>`;
}

/** Vẽ danh sách: gộp theo nhà khi đang xem tất cả các nhà, ngược lại vẽ một khối. */
export function byHouse(list, roomIdOf, block, note = () => '') {
  if (!showHouse()) return block(list);
  return groupByHouse(list, roomIdOf).map(({ prop, items }) => `
    <section class="house-group">${houseHead(prop, note(prop, items))}${block(items)}</section>`).join('');
}

export { roomLabel };

/** Ô mã phòng trong bảng: kèm mã nhà khi danh sách có phòng của nhiều nhà. */
export function roomCell(roomId) {
  const r = room(roomId);
  if (!r) return '';
  if (!showHouse()) return esc(r.code);
  const p = S().propertyById.get(r.property_id);
  return `<span class="room-code">${houseTag(p)}${esc(r.code)}</span>`;
}

/** Gợi ý mã phòng tiếp theo trong nhà: P10 -> P11. */
export function suggestRoomCode(propertyId = null) {
  let best = null;
  const rooms = S().all.rooms.filter((r) => propertyId == null || r.property_id === propertyId);
  for (const r of rooms) {
    const m = /^(.*?)(\d+)$/.exec(r.code);
    if (!m) continue;
    const n = Number(m[2]);
    if (!best || n > best.n) best = { prefix: m[1], n, width: m[2].length };
  }
  if (!best) return 'P01';
  return `${best.prefix}${String(best.n + 1).padStart(best.width, '0')}`;
}
