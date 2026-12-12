// Các chức năng /api/... chạy ngay trong trình duyệt, thay cho máy chủ Python (app/server.py).
// Mỗi hàm xử lý giữ đúng kiểm tra, thông báo lỗi và nhật ký của bản Python; chỉ khác chỗ ghi dữ liệu:
// gom các thay đổi thành một lần ghi (store.commit), xoá là đánh dấu deleted.
//
// store (xem firestore-store.js, test/support/memory-store.js):
//   all(col)            -> mảng bản ghi còn dùng (không gồm bản đã xoá)
//   get(col, key)       -> bản ghi hoặc null
//   config(name)        -> tài liệu config/{name} hoặc null
//   commit(ops)         -> ghi một lượt: {type:'set'|'update'|'delete'|'remove', col, key, data}
//                          (delete = đánh dấu deleted; remove = xoá hẳn, chỉ dùng cho members)
//   activity(filter)    -> nhật ký theo bộ lọc {before, user, propertyId, limit}
// ids.next(col)         -> mã số mới cho bản ghi
// clock.today()         -> 'YYYY-MM-DD' theo giờ máy; clock.minute() -> 'YYYY-MM-DDTHH:MM'

import {
  ApiError, PAYMENT_METHODS, ROUNDING_MODES, text, integer, ident, real, dateStr, periodStr, periodLabel,
  calcInvoice, normalizeFees, checkReadings, fmtMoney, money, computeState, tenantBalance, pyStr,
} from './logic.js';
import { buildWorkbook } from './xlsx.js';
import {
  DEFAULT_TRANSFER_NOTE, PROPERTY_SETTING_KEYS, mergePropertySettings, mergeSettings, asciiFold, codeFromName,
} from './settings.js';

export { APP_VERSION } from '../version.js';
import { APP_VERSION } from '../version.js';

// Giá trị mặc định của từng bảng khi thêm mới (như DEFAULT trong SQLite).
const DEFAULTS = {
  properties: { address: '', ward: '', province: '', phone: '', owner: '', settings: {}, active: true, sort: 0, note: '' },
  rooms: { name: '', floor: '', area: null, rent: 0, services: null, elec_start: null, water_start: null, note: '' },
  tenants: { phone: '', id_number: '', birth_date: null, hometown: '', vehicle: '', occupants: 1, start_date: null,
    end_date: null, deposit: 0, status: 'active', move_out_date: null, deposit_refund: null, note: '',
    gender: '', email: '', residence_status: '', residence_date: null, residence_until: null },
  invoices: { tenant_id: null, tenant_name: '', elec_old: null, elec_new: null, elec_price: 0, water_old: null,
    water_new: null, water_price: 0, rent: 0, rent_note: '', fees: [], adjust: 0, adjust_note: '', elec_amount: 0,
    water_amount: 0, fees_amount: 0, rounding: 0, total: 0, note: '', created_by: null },
  payments: { tenant_id: null, invoice_id: null, method: '', note: '', created_by: null },
  transactions: { property_id: null, room_id: null, category: 'Khác', content: '', note: '', created_by: null },
  handovers: { note: '', status: 'pending', confirmed_at: null },
  readings: { elec_old: null, elec_new: null, water_old: null, water_new: null, updated_by: null },
  members: { phone: '', active: true, last_login: null, role: 'manager' },
};

const READING_FIELDS = ['elec_old', 'elec_new', 'water_old', 'water_new'];
const PROPERTY_CODE_RE = /^[A-Z0-9]{1,6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Tạm trú: '' chưa đăng ký, 'submitted' đã nộp hồ sơ, 'registered' đã được đăng ký.
const RESIDENCE_STATUSES = ['', 'submitted', 'registered'];
const GENDERS = ['', 'Nam', 'Nữ'];
// Số định danh cá nhân (CCCD) 12 chữ số; CMND cũ 9 chữ số.
const ID_NUMBER_RE = /^(\d{9}|\d{12})$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const isDict = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
// Đúng/sai theo kiểu Python (0, '', [], {} là sai).
const pyBool = (v) => !(v === null || v === undefined || v === false || v === 0 || v === ''
  || (Array.isArray(v) && v.length === 0) || (isDict(v) && Object.keys(v).length === 0));
const nocase = (s) => String(s ?? '').replace(/[A-Z]/g, (c) => c.toLowerCase());
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const sliceChars = (s, n) => (s.length <= n ? s : Array.from(s).slice(0, n).join(''));

export function readingKey(roomId, period) {
  return `${roomId}_${period}`;
}

// Người đang dùng: owner = chủ nhà; user = tài liệu members của người quản lý.
export function makeCtx(ident) {
  const user = ident?.owner ? null : ident?.user || null;
  return {
    isOwner: Boolean(ident?.owner),
    email: ident?.email || null,
    user,
    userId: user ? user.id : null,
    actor: user ? user.name : 'Chủ nhà',
  };
}

export function createBackend({ store, ids, clock }) {
  // ------------------------------------------------------------------ đọc
  const all = (col) => store.all(col);
  const get = (col, key) => (key === null || key === undefined ? null : store.get(col, key));

  function getOr404(col, id, label) {
    const row = get(col, id);
    if (!row) throw new ApiError(404, `Không tìm thấy ${label}.`);
    return row;
  }

  function roomPropertyId(roomId) {
    const r = get('rooms', roomId);
    return r ? r.property_id : null;
  }

  function sortedProperties() {
    return all('properties').slice().sort((a, b) => cmp(b.active ? 1 : 0, a.active ? 1 : 0)
      || cmp(a.sort, b.sort) || cmp(a.id, b.id));
  }

  function getProperty(id) {
    const p = get('properties', id);
    return p ? { ...p, settings: mergePropertySettings(p.settings), active: Boolean(p.active) } : null;
  }

  function propertySettings(id) {
    const p = getProperty(id);
    return p ? p.settings : mergePropertySettings({});
  }

  function managers() {
    return all('members').filter((m) => m.role === 'manager');
  }

  function getUser(id) {
    return managers().find((m) => m.id === id) || null;
  }

  function sortedUsers() {
    return managers().slice().sort((a, b) => cmp(b.active ? 1 : 0, a.active ? 1 : 0)
      || cmp(nocase(a.name), nocase(b.name)) || cmp(a.id, b.id));
  }

  // Số nhà: người quản lý chỉ thấy nhà được giao nên lấy từ config/summary (chủ nhà ghi).
  function propertyCount() {
    return store.config('summary')?.property_count ?? all('properties').length;
  }

  function summaryOp(ops, changes) {
    const data = { ...(store.config('summary') || {}), ...changes };
    delete data.updated_at;
    ops.push({ type: 'set', col: 'config', key: 'summary', data });
  }

  // Mã phòng kèm mã nhà khi có từ hai nhà trở lên, VD "VP P01".
  function roomLabel(room) {
    if (typeof room === 'number') room = get('rooms', room);
    if (!room) return '';
    if (propertyCount() > 1) {
      const p = get('properties', room.property_id);
      if (p) return `${p.code} ${room.code}`;
    }
    return room.code;
  }

  // ------------------------------------------------------------------ ghi
  function newRow(col, data) {
    const id = ids.next(col);
    return { id, row: { ...DEFAULTS[col], ...data, id } };
  }

  function insertOp(ops, col, data) {
    const { id, row } = newRow(col, data);
    ops.push({ type: 'set', col, key: String(id), data: row });
    return id;
  }

  function updateOp(ops, col, key, data) {
    ops.push({ type: 'update', col, key: String(key), data });
  }

  // Xoá = đánh dấu deleted; `extra` ghi thêm vài trường (VD người bỏ chỉ số điện nước).
  function deleteOp(ops, col, key, extra = null) {
    ops.push({ type: 'delete', col, key: String(key), ...(extra ? { data: extra } : {}) });
  }

  function logOp(ops, ctx, action, entity, entityId = null, propertyId = null, summary = '') {
    const id = ids.next('activity');
    ops.push({
      type: 'set', col: 'activity', key: String(id), data: {
        id, user_id: ctx.userId, actor: ctx.actor, action, entity, entity_id: entityId ?? null,
        property_id: propertyId ?? null, summary: sliceChars(summary || '', 300), ip: '',
      },
    });
  }

  // Danh sách tên người quản lý cho người khác xem (config/people).
  // Người quản lý không đọc được members của người khác nên cần bản này để hiện "người thu".
  function peopleOp(ops, members) {
    const people = {};
    for (const m of members) {
      if (m.role === 'manager') people[m.id] = { name: m.name, property_ids: m.property_ids, active: Boolean(m.active) };
    }
    ops.push({ type: 'set', col: 'config', key: 'people', data: { list: people } });
  }

  // Người quản lý (tên, nhà được giao), theo thứ tự như app cũ. Lấy từ config/people nếu có.
  function peopleRows() {
    const saved = store.config('people')?.list;
    const rows = saved ? Object.entries(saved).map(([id, p]) => ({ id: Number(id), ...p })) : managers();
    return rows.slice().sort((a, b) => cmp(b.active ? 1 : 0, a.active ? 1 : 0)
      || cmp(nocase(a.name), nocase(b.name)) || cmp(a.id, b.id));
  }

  // ------------------------------------------------------------------ quyền
  function allow(ctx, propertyId) {
    if (ctx.isOwner) return true;
    if (ctx.user && propertyId !== null && propertyId !== undefined
      && ctx.user.property_ids.includes(Number(propertyId))) return true;
    if (propertyId === null || propertyId === undefined) {
      throw new ApiError(403, 'Chỉ chủ nhà mới ghi được khoản chung của các nhà.');
    }
    throw new ApiError(403, 'Bạn không được giao quản lý nhà này.');
  }

  function ownOrOwner(ctx, createdBy, what) {
    if (!ctx.isOwner && createdBy !== ctx.userId) {
      throw new ApiError(403, `Bạn chỉ sửa được ${what} do chính bạn ghi.`);
    }
  }

  // ------------------------------------------------------------------ trạng thái
  function filterState(state, propertyIds) {
    const rooms = state.rooms.filter((r) => propertyIds.has(r.property_id));
    const roomIds = new Set(rooms.map((r) => r.id));
    const out = { ...state, rooms };
    out.tenants = state.tenants.filter((t) => roomIds.has(t.room_id));
    out.invoices = state.invoices.filter((i) => roomIds.has(i.room_id));
    out.payments = state.payments.filter((p) => roomIds.has(p.room_id));
    out.transactions = state.transactions.filter((t) => propertyIds.has(t.property_id) || roomIds.has(t.room_id));
    if (state.properties) out.properties = state.properties.filter((p) => propertyIds.has(p.id));
    if (state.readings) out.readings = state.readings.filter((x) => roomIds.has(x.room_id));
    return out;
  }

  // Tiền mặt mỗi người quản lý đang giữ = tiền mặt thu của khách + khoản thu khác họ ghi
  // − khoản chi họ ghi − tiền đã nộp chủ (đã được chủ xác nhận).
  function cashSummary(userIds = null) {
    let users = sortedUsers();
    if (userIds !== null) users = users.filter((u) => userIds.includes(u.id));
    const payments = all('payments');
    const txs = all('transactions');
    const handovers = all('handovers');
    const sum = (rows, pred, field = 'amount') => rows.reduce((s, r) => (pred(r) ? s + r[field] : s), 0);
    return users.map((u) => {
      const uid = u.id;
      const collected = sum(payments, (p) => p.created_by === uid && p.method === 'Tiền mặt');
      const other = sum(txs, (t) => t.created_by === uid && t.type === 'thu');
      const spent = sum(txs, (t) => t.created_by === uid && t.type === 'chi');
      const handed = sum(handovers, (h) => h.user_id === uid && h.status === 'confirmed');
      const pending = sum(handovers, (h) => h.user_id === uid && h.status === 'pending');
      return { user_id: uid, collected, other, spent, handed, pending, holding: collected + other - spent - handed };
    });
  }

  function buildState(ctx) {
    const state = computeState({
      rooms: all('rooms'), tenants: all('tenants'), invoices: all('invoices'),
      payments: all('payments'), transactions: all('transactions'),
    });
    const invoiced = new Set(state.invoices.map((i) => readingKey(i.room_id, i.period)));
    state.readings = all('readings').filter((r) => !invoiced.has(readingKey(r.room_id, r.period)))
      .map((r) => ({ ...r }))
      .sort((a, b) => cmp(a.period, b.period) || cmp(a.room_id, b.room_id));
    const settings = mergeSettings(store.config('settings'));
    state.properties = sortedProperties().map((p) => ({ ...p, settings: mergePropertySettings(p.settings),
      active: Boolean(p.active) }));
    const users = sortedUsers();
    const mine = new Set(ctx.user ? ctx.user.property_ids : []);
    const people = peopleRows().filter((u) => ctx.isOwner || (u.property_ids || []).some((i) => mine.has(i)))
      .map((u) => ({ id: u.id, name: u.name }));
    let out = state;
    const byDateDesc = (a, b) => cmp(b.date, a.date) || cmp(b.id, a.id);
    if (ctx.isOwner) {
      const ownerIds = store.config('private')?.owner_id_numbers || {};
      for (const p of out.properties) p.owner_id_number = ownerIds[String(p.id)] || '';
      out.users = users.map((u) => ({ ...u }));
      out.handovers = all('handovers').slice().sort(byDateDesc).map((h) => ({ ...h }));
      out.cash = cashSummary();
    } else {
      out = filterState(state, new Set(ctx.user.property_ids));
      out.users = [];
      out.handovers = all('handovers').filter((h) => h.user_id === ctx.userId).sort(byDateDesc).map((h) => ({ ...h }));
      out.cash = cashSummary([ctx.userId]);
    }
    out.people = people;
    out.settings = settings;
    out.meta = {
      version: APP_VERSION,
      today: clock.today(),
      user: {
        id: ctx.userId, name: ctx.actor, role: ctx.isOwner ? 'owner' : 'manager',
        property_ids: ctx.user ? ctx.user.property_ids : null,
        email: ctx.user ? ctx.user.email : ctx.email,
      },
      last_backup: ctx.isOwner ? store.config('summary')?.last_backup ?? null : null,
    };
    return out;
  }

  // ------------------------------------------------------------------ phòng
  function parseRoom(b, existing = null) {
    const code = text(b.code, 20);
    if (!code) throw new ApiError(400, 'Vui lòng nhập mã phòng.');
    let propertyId = ident(b.property_id, 'nhà');
    if (propertyId === null) {
      if (existing) propertyId = existing.property_id;
      else {
        const active = all('properties').filter((p) => p.active);
        if (active.length !== 1) throw new ApiError(400, 'Vui lòng chọn nhà cho phòng này.');
        propertyId = active[0].id;
      }
    }
    if (!get('properties', propertyId)) throw new ApiError(400, 'Nhà không tồn tại.');
    let services = b.services ?? null;
    if (services !== null) {
      if (!Array.isArray(services)) throw new ApiError(400, 'Danh sách dịch vụ không hợp lệ.');
      services = services.filter((s) => text(s, 40)).map((s) => text(s, 40));
    }
    const name = text(b.name, 100) || code;
    const floor = text(b.floor, 30);
    const area = real(b.area, 'diện tích', { minimum: 0 });
    const rent = integer(b.rent, 'giá thuê', { minimum: 0, def: 0 });
    const elecStart = real(b.elec_start, 'chỉ số điện ban đầu', { minimum: 0 });
    const waterStart = real(b.water_start, 'chỉ số nước ban đầu', { minimum: 0 });
    return { property_id: propertyId, code, name, floor, area, rent, services, elec_start: elecStart,
      water_start: waterStart, note: text(b.note, 1000) };
  }

  function roomCodeTaken(propertyId, code, excludeId = null) {
    const taken = all('rooms').some((r) => r.property_id === propertyId && nocase(r.code) === nocase(code)
      && (!excludeId || r.id !== excludeId));
    if (taken) {
      const p = getProperty(propertyId);
      throw new ApiError(409, `Nhà ${p.name} đã có phòng "${code}".`);
    }
  }

  function roomCreate(ctx, b) {
    const data = parseRoom(b);
    allow(ctx, data.property_id);
    roomCodeTaken(data.property_id, data.code);
    const ops = [];
    const id = insertOp(ops, 'rooms', data);
    logOp(ops, ctx, 'them', 'room', id, data.property_id, `Thêm phòng ${roomLabel({ ...data, id })}`);
    return { ops, result: { id } };
  }

  function roomUpdate(ctx, b, roomId) {
    const existing = getOr404('rooms', roomId, 'phòng');
    allow(ctx, existing.property_id);
    const data = parseRoom(b, existing);
    if (data.property_id !== existing.property_id) {
      allow(ctx, data.property_id);
      if (all('invoices').some((i) => i.room_id === roomId)) {
        throw new ApiError(400, `Phòng ${existing.code} đã có hoá đơn nên không chuyển sang nhà khác được.`);
      }
    }
    roomCodeTaken(data.property_id, data.code, roomId);
    const ops = [];
    updateOp(ops, 'rooms', roomId, data);
    for (const t of all('transactions')) {
      if (t.room_id === roomId && t.property_id !== data.property_id) {
        updateOp(ops, 'transactions', t.id, { property_id: data.property_id });
      }
    }
    logOp(ops, ctx, 'sua', 'room', roomId, data.property_id,
      `Sửa thông tin phòng ${roomLabel({ ...existing, ...data })}`);
    return { ops };
  }

  function roomDelete(ctx, b, roomId) {
    const room = getOr404('rooms', roomId, 'phòng');
    allow(ctx, room.property_id);
    if (all('tenants').some((t) => t.room_id === roomId)) {
      throw new ApiError(409, `Phòng ${room.code} đã có người thuê (hoặc lịch sử thuê) nên không thể xoá.`);
    }
    if (all('invoices').some((i) => i.room_id === roomId)) {
      throw new ApiError(409, `Phòng ${room.code} đã có hoá đơn nên không thể xoá.`);
    }
    const label = roomLabel(room);
    const ops = [];
    for (const p of all('payments')) if (p.room_id === roomId) deleteOp(ops, 'payments', p.id);
    for (const t of all('transactions')) if (t.room_id === roomId) updateOp(ops, 'transactions', t.id, { room_id: null });
    deleteOp(ops, 'rooms', roomId);
    logOp(ops, ctx, 'xoa', 'room', roomId, room.property_id, `Xoá phòng ${label}`);
    return { ops };
  }

  // ------------------------------------------------------------------ người thuê
  function parseTenant(b) {
    const roomId = ident(b.room_id, 'phòng', { required: true });
    if (!get('rooms', roomId)) throw new ApiError(400, 'Phòng không tồn tại.');
    const name = text(b.name, 100);
    if (!name) throw new ApiError(400, 'Vui lòng nhập họ tên người thuê.');
    const start = dateStr(b.start_date, 'ngày bắt đầu hợp đồng');
    const end = dateStr(b.end_date, 'ngày kết thúc hợp đồng');
    if (start && end && end < start) throw new ApiError(400, 'Ngày kết thúc hợp đồng phải sau ngày bắt đầu.');
    const data = { room_id: roomId, name, phone: text(b.phone, 30), id_number: text(b.id_number, 30) };
    data.birth_date = dateStr(b.birth_date, 'ngày sinh');
    data.hometown = text(b.hometown, 200);
    data.vehicle = text(b.vehicle, 100);
    data.occupants = integer(b.occupants, 'số người ở', { minimum: 1, def: 1 });
    data.start_date = start;
    data.end_date = end;
    data.deposit = integer(b.deposit, 'tiền cọc', { minimum: 0, def: 0 });
    data.note = text(b.note, 2000);
    // Các trường thêm cho tờ khai tạm trú: chỉ đổi khi có gửi lên (form cũ, bản ghi cũ không bị xoá mất).
    if (has(b, 'gender')) {
      const gender = text(b.gender, 5);
      if (!GENDERS.includes(gender)) throw new ApiError(400, 'Giới tính chỉ chọn Nam hoặc Nữ.');
      data.gender = gender;
    }
    if (has(b, 'email')) {
      const email = text(b.email, 100);
      if (email && !EMAIL_RE.test(email)) throw new ApiError(400, 'Email không hợp lệ, VD: ten@gmail.com.');
      data.email = email;
    }
    if (has(b, 'residence_status')) {
      const status = text(b.residence_status, 20);
      if (!RESIDENCE_STATUSES.includes(status)) throw new ApiError(400, 'Trạng thái tạm trú không hợp lệ.');
      data.residence_status = status;
      data.residence_date = status ? dateStr(b.residence_date, 'ngày nộp/đăng ký tạm trú') : null;
      data.residence_until = status === 'registered' ? dateStr(b.residence_until, 'hạn tạm trú') : null;
      if (data.residence_date && data.residence_until && data.residence_until < data.residence_date) {
        throw new ApiError(400, 'Hạn tạm trú phải sau ngày đăng ký.');
      }
    }
    if (has(b, 'status')) {
      const status = text(b.status, 10);
      if (status !== 'active' && status !== 'left') throw new ApiError(400, 'Trạng thái không hợp lệ.');
      data.status = status;
      if (status === 'active') {
        data.move_out_date = null;
        data.deposit_refund = null;
      } else {
        data.move_out_date = dateStr(b.move_out_date, 'ngày trả phòng') || clock.today();
        data.deposit_refund = integer(b.deposit_refund, 'tiền hoàn cọc', { minimum: 0 });
      }
    }
    return data;
  }

  function tenantCreate(ctx, b) {
    const data = parseTenant(b);
    const pid = roomPropertyId(data.room_id);
    allow(ctx, pid);
    const ops = [];
    const id = insertOp(ops, 'tenants', { ...data, property_id: pid });
    logOp(ops, ctx, 'them', 'tenant', id, pid, `Thêm người thuê ${data.name} vào phòng ${roomLabel(data.room_id)}`);
    return { ops, result: { id } };
  }

  function tenantUpdate(ctx, b, tenantId) {
    const old = getOr404('tenants', tenantId, 'người thuê');
    allow(ctx, roomPropertyId(old.room_id));
    const data = parseTenant(b);
    const pid = roomPropertyId(data.room_id);
    allow(ctx, pid);
    const ops = [];
    updateOp(ops, 'tenants', tenantId, { ...data, property_id: pid });
    const moved = data.room_id !== old.room_id ? `, chuyển sang phòng ${roomLabel(data.room_id)}` : '';
    logOp(ops, ctx, 'sua', 'tenant', tenantId, pid, `Sửa thông tin người thuê ${data.name}${moved}`);
    return { ops };
  }

  function tenantDelete(ctx, b, tenantId) {
    const t = getOr404('tenants', tenantId, 'người thuê');
    allow(ctx, roomPropertyId(t.room_id));
    if (all('invoices').some((i) => i.tenant_id === tenantId) || all('payments').some((p) => p.tenant_id === tenantId)) {
      throw new ApiError(409, `${t.name} đã có hoá đơn/thanh toán nên không thể xoá. `
        + 'Hãy dùng chức năng "Trả phòng" để lưu lại lịch sử.');
    }
    const ops = [];
    deleteOp(ops, 'tenants', tenantId);
    logOp(ops, ctx, 'xoa', 'tenant', tenantId, roomPropertyId(t.room_id),
      `Xoá người thuê ${t.name} (phòng ${roomLabel(t.room_id)})`);
    return { ops };
  }

  function tenantMoveout(ctx, b, tenantId) {
    const t = getOr404('tenants', tenantId, 'người thuê');
    allow(ctx, roomPropertyId(t.room_id));
    if (t.status === 'left') throw new ApiError(400, 'Người thuê này đã trả phòng.');
    const date = dateStr(b.date, 'ngày trả phòng', { required: true });
    if (t.start_date && date < t.start_date) {
      throw new ApiError(400, `Ngày trả phòng phải từ ngày vào ở (${dmy(t.start_date)}) trở đi.`);
    }
    const applyDeposit = integer(b.apply_deposit, 'số tiền trừ cọc', { minimum: 0, def: 0 });
    const refund = integer(b.refund, 'số tiền hoàn cọc', { minimum: 0, def: 0 });
    const recordForfeit = pyBool(b.record_forfeit);
    const note = text(b.note, 500);
    if (applyDeposit + refund > t.deposit) throw new ApiError(400, 'Tiền trừ cọc cộng tiền hoàn cọc vượt quá số tiền cọc.');
    const balance = tenantBalance(all('invoices'), all('payments'), tenantId);
    if (applyDeposit > Math.max(balance, 0)) {
      throw new ApiError(400, `Số tiền trừ cọc lớn hơn công nợ hiện tại (${fmtMoney(Math.max(balance, 0))}đ).`);
    }
    const forfeit = t.deposit - applyDeposit - refund;
    const room = getOr404('rooms', t.room_id, 'phòng');
    const ops = [];
    if (applyDeposit > 0) {
      insertOp(ops, 'payments', {
        room_id: t.room_id, tenant_id: tenantId, invoice_id: null, date, amount: applyDeposit, method: 'Trừ cọc',
        note: 'Trừ tiền cọc khi trả phòng', created_by: ctx.userId, property_id: room.property_id,
      });
    }
    if (forfeit > 0 && recordForfeit) {
      insertOp(ops, 'transactions', {
        date, type: 'thu', property_id: room.property_id, room_id: t.room_id, category: 'Tiền cọc',
        content: `Giữ lại tiền cọc khi trả phòng ${room.code} - ${t.name}`, amount: forfeit, note,
        created_by: ctx.userId,
      });
    }
    let log = `Trả phòng ngày ${dmy(date)}`;
    if (note) log += `: ${note}`;
    const newNote = (t.note ? t.note + '\n' : '') + log;
    updateOp(ops, 'tenants', tenantId, { status: 'left', move_out_date: date, deposit_refund: refund,
      note: sliceChars(newNote, 2000) });
    logOp(ops, ctx, 'tra-phong', 'tenant', tenantId, room.property_id, `${t.name} trả phòng ${roomLabel(room)}`);
    return { ops };
  }

  // ------------------------------------------------------------------ hoá đơn
  function parseInvoice(b, existing = null) {
    const roomId = ident(b.room_id, 'phòng', { required: true });
    const room = get('rooms', roomId);
    if (!room) throw new ApiError(400, 'Phòng không tồn tại.');
    const settings = propertySettings(room.property_id);
    const tenantId = ident(b.tenant_id, 'người thuê');
    let tenantName = text(b.tenant_name, 100);
    if (tenantId) {
      const t = get('tenants', tenantId);
      if (!t) throw new ApiError(400, 'Người thuê không tồn tại.');
      const sameAsBefore = existing !== null && existing.tenant_id === tenantId;
      if (t.room_id !== roomId && !sameAsBefore) throw new ApiError(400, `${t.name} không thuộc phòng ${room.code}.`);
      tenantName = t.name;
    }
    const inv = { room_id: roomId, tenant_id: tenantId, tenant_name: tenantName };
    inv.period = periodStr(b.period);
    inv.issue_date = dateStr(b.issue_date, 'ngày lập hoá đơn', { required: true });
    inv.elec_old = real(b.elec_old, 'chỉ số điện cũ', { minimum: 0 });
    inv.elec_new = real(b.elec_new, 'chỉ số điện mới', { minimum: 0 });
    inv.elec_price = integer(b.elec_price, 'đơn giá điện', { minimum: 0, def: 0 });
    inv.water_old = real(b.water_old, 'chỉ số nước cũ', { minimum: 0 });
    inv.water_new = real(b.water_new, 'chỉ số nước mới', { minimum: 0 });
    inv.water_price = integer(b.water_price, 'đơn giá nước', { minimum: 0, def: 0 });
    inv.rent = integer(b.rent, 'tiền phòng', { minimum: 0, def: 0 });
    inv.rent_note = text(b.rent_note, 200);
    inv.fees = normalizeFees(b.fees);
    inv.adjust = integer(b.adjust, 'giảm trừ / phụ thu', { def: 0 });
    inv.adjust_note = text(b.adjust_note, 200);
    inv.note = text(b.note, 1000);
    checkReadings(inv.elec_old, inv.elec_new, `điện phòng ${room.code}`);
    checkReadings(inv.water_old, inv.water_new, `nước phòng ${room.code}`);
    const amounts = calcInvoice(inv, settings.invoice.rounding ?? 'none');
    if (existing !== null && amounts.total - amounts.rounding === existing.total - existing.rounding) {
      // Sửa ghi chú, ngày lập... không làm đổi số tiền: giữ cách làm tròn lúc lập hoá đơn.
      amounts.rounding = existing.rounding;
      amounts.total = existing.total;
    }
    if (amounts.total < 0) throw new ApiError(400, `Tổng tiền hoá đơn phòng ${room.code} không được âm.`);
    Object.assign(inv, amounts);
    return { inv, roomCode: room.code, propertyId: room.property_id };
  }

  function findDuplicate(inv, excludeId = null) {
    return all('invoices').find((i) => i.period === inv.period && i.room_id === inv.room_id
      && (!inv.tenant_id || i.tenant_id === inv.tenant_id) && (!excludeId || i.id !== excludeId)) || null;
  }

  function dropReading(ops, ctx, roomId, period) {
    const key = readingKey(roomId, period);
    if (get('readings', key)) deleteOp(ops, 'readings', key, { updated_by: ctx.userId });
  }

  function invoiceCreate(ctx, b) {
    const items = Array.isArray(b.items) ? b.items : [b];
    if (!items.length) throw new ApiError(400, 'Không có hoá đơn nào để lưu.');
    if (items.length > 500) throw new ApiError(400, 'Quá nhiều hoá đơn trong một lần lưu.');
    const parsed = [];
    for (const item of items) {
      if (!isDict(item)) throw new ApiError(400, 'Dữ liệu hoá đơn không hợp lệ.');
      const p = parseInvoice(item);
      allow(ctx, p.propertyId);
      if (!pyBool(item.allow_duplicate) && findDuplicate(p.inv)) {
        throw new ApiError(409, `Phòng ${p.roomCode} đã có hoá đơn tháng ${periodLabel(p.inv.period)}.`,
          { code: 'duplicate' });
      }
      parsed.push(p);
    }
    const ops = [];
    const newIds = [];
    for (const { inv, propertyId } of parsed) {
      const id = insertOp(ops, 'invoices', { ...inv, created_by: ctx.userId, property_id: propertyId });
      newIds.push(id);
      // Số điện nước ghi dở của phòng đã nằm trong hoá đơn: bỏ bản nháp.
      dropReading(ops, ctx, inv.room_id, inv.period);
      logOp(ops, ctx, 'them', 'invoice', id, propertyId,
        `Lập hoá đơn tháng ${periodLabel(inv.period)} phòng ${roomLabel(inv.room_id)}: ${money(inv.total)}`);
    }
    return { ops, result: { ids: newIds } };
  }

  // Lưu chỉ số điện nước đang ghi của một phòng (chưa lập hoá đơn), để thiết bị khác cũng thấy.
  // Chỉ đổi các ô có trong `values`; null = bỏ ô đó.
  function readingsSave(ctx, b) {
    const roomId = ident(b.room_id, 'phòng', { required: true });
    const period = periodStr(b.period);
    const propertyId = roomPropertyId(roomId);
    if (propertyId === null) throw new ApiError(404, 'Phòng không tồn tại.');
    allow(ctx, propertyId);
    const values = b.values;
    if (!isDict(values) || !READING_FIELDS.some((f) => has(values, f))) {
      throw new ApiError(400, 'Không có chỉ số nào để lưu.');
    }
    if (all('invoices').some((i) => i.room_id === roomId && i.period === period)) {
      throw new ApiError(409, `Phòng ${roomLabel(roomId)} đã có hoá đơn tháng ${periodLabel(period)}.`,
        { code: 'invoiced' });
    }
    const key = readingKey(roomId, period);
    const old = get('readings', key);
    const row = {};
    for (const f of READING_FIELDS) row[f] = old ? old[f] : null;
    for (const f of READING_FIELDS) {
      if (has(values, f)) {
        const v = values[f];
        row[f] = v === null || v === undefined ? null : sliceChars(pyStr(v).replace(/[\x00-\x1f\x7f]/g, '').trim(), 20);
      }
    }
    const ops = [];
    let saved;
    if (READING_FIELDS.every((f) => row[f] === null || row[f] === '')) {
      if (old) deleteOp(ops, 'readings', key, { updated_by: ctx.userId });
      saved = null;
    } else {
      const data = { room_id: roomId, period, ...row, updated_by: ctx.userId, property_id: propertyId };
      ops.push({ type: 'set', col: 'readings', key, data });
      saved = data;
    }
    return { ops, result: () => ({ reading: saved ? store.get('readings', key) : null }) };
  }

  function invoiceUpdate(ctx, b, invoiceId) {
    const existing = getOr404('invoices', invoiceId, 'hoá đơn');
    allow(ctx, roomPropertyId(existing.room_id));
    const { inv, propertyId } = parseInvoice(b, existing);
    allow(ctx, propertyId);
    const ops = [];
    updateOp(ops, 'invoices', invoiceId, { ...inv, property_id: propertyId });
    dropReading(ops, ctx, inv.room_id, inv.period);
    // Giữ thanh toán gắn đúng người thuê / phòng của hoá đơn.
    for (const p of all('payments')) {
      if (p.invoice_id === invoiceId && (p.room_id !== inv.room_id || p.tenant_id !== inv.tenant_id
        || p.property_id !== propertyId)) {
        updateOp(ops, 'payments', p.id, { room_id: inv.room_id, tenant_id: inv.tenant_id, property_id: propertyId });
      }
    }
    const change = existing.total !== inv.total ? ` (trước đây ${money(existing.total)})` : '';
    logOp(ops, ctx, 'sua', 'invoice', invoiceId, propertyId,
      `Sửa hoá đơn tháng ${periodLabel(inv.period)} phòng ${roomLabel(inv.room_id)}: ${money(inv.total)}${change}`);
    return { ops };
  }

  function invoiceDelete(ctx, b, invoiceId, query) {
    const existing = getOr404('invoices', invoiceId, 'hoá đơn');
    allow(ctx, roomPropertyId(existing.room_id));
    const pays = all('payments').filter((p) => p.invoice_id === invoiceId);
    const n = pays.length;
    const s = pays.reduce((acc, p) => acc + p.amount, 0);
    const keep = query.get('keep_payments') === '1';
    if (n && !keep && query.get('with_payments') !== '1') {
      throw new ApiError(409, `Hoá đơn đã có ${n} lần thu tiền (${fmtMoney(s)} đ).`,
        { code: 'has_payments', count: n, amount: s });
    }
    const ops = [];
    for (const p of pays) {
      // Giữ tiền đã thu trong tài khoản của người thuê / phòng; tiền tự trừ vào hoá đơn khác.
      if (keep) updateOp(ops, 'payments', p.id, { invoice_id: null });
      else deleteOp(ops, 'payments', p.id);
    }
    deleteOp(ops, 'invoices', invoiceId);
    let extra = '';
    if (n) extra = keep ? ', giữ lại tiền đã thu' : `, xoá cả ${n} lần thu tiền`;
    logOp(ops, ctx, 'xoa', 'invoice', invoiceId, roomPropertyId(existing.room_id),
      `Xoá hoá đơn tháng ${periodLabel(existing.period)} phòng ${roomLabel(existing.room_id)}: `
      + `${money(existing.total)}${extra}`);
    return { ops };
  }

  // ------------------------------------------------------------------ thanh toán
  function parsePaymentFields(b) {
    let method = text(b.method, 30);
    if (!PAYMENT_METHODS.includes(method)) method = 'Khác';
    const date = dateStr(b.date, 'ngày thu', { required: true });
    const amount = integer(b.amount, 'số tiền', { required: true, minimum: 1 });
    return { date, amount, method, note: text(b.note, 500) };
  }

  function paymentCreate(ctx, b) {
    const invoiceId = ident(b.invoice_id, 'hoá đơn');
    let inv = null;
    let roomId;
    let tenantId;
    if (invoiceId) {
      inv = getOr404('invoices', invoiceId, 'hoá đơn');
      roomId = inv.room_id;
      tenantId = inv.tenant_id;
    } else {
      roomId = ident(b.room_id, 'phòng', { required: true });
      getOr404('rooms', roomId, 'phòng');
      tenantId = ident(b.tenant_id, 'người thuê');
      if (tenantId) getOr404('tenants', tenantId, 'người thuê');
    }
    const pid = roomPropertyId(roomId);
    allow(ctx, pid);
    const data = parsePaymentFields(b);
    let waive = integer(b.waive, 'số tiền miễn giảm', { minimum: 0, def: 0 });
    const ops = [];
    const id = insertOp(ops, 'payments', { room_id: roomId, tenant_id: tenantId, invoice_id: invoiceId, ...data,
      created_by: ctx.userId, property_id: pid });
    const what = inv ? ` hoá đơn tháng ${periodLabel(inv.period)}` : '';
    logOp(ops, ctx, 'thu', 'payment', id, pid,
      `Thu ${money(data.amount)} phòng ${roomLabel(roomId)}${what}`
      + `${data.method ? ` (${data.method})` : ''}`
      + `${waive && inv ? `, miễn giảm ${money(Math.min(waive, inv.total))}` : ''}`);
    if (waive && inv) {
      waive = Math.min(waive, inv.total);
      const note = (inv.adjust_note ? inv.adjust_note + '; ' : '') + `Miễn giảm ${fmtMoney(waive)} đ khi thu tiền`;
      updateOp(ops, 'invoices', invoiceId, { adjust: inv.adjust - waive, total: inv.total - waive,
        adjust_note: sliceChars(note, 200) });
    }
    return { ops, result: { id } };
  }

  function paymentUpdate(ctx, b, paymentId) {
    const pay = getOr404('payments', paymentId, 'khoản thu');
    const pid = roomPropertyId(pay.room_id);
    allow(ctx, pid);
    ownOrOwner(ctx, pay.created_by, 'khoản thu');
    const data = parsePaymentFields(b);
    const ops = [];
    updateOp(ops, 'payments', paymentId, data);
    const change = pay.amount !== data.amount ? ` (trước đây ${money(pay.amount)})` : '';
    logOp(ops, ctx, 'sua', 'payment', paymentId, pid,
      `Sửa khoản thu phòng ${roomLabel(pay.room_id)}: ${money(data.amount)}${change}`);
    return { ops };
  }

  function paymentDelete(ctx, b, paymentId) {
    const pay = getOr404('payments', paymentId, 'khoản thu');
    const pid = roomPropertyId(pay.room_id);
    allow(ctx, pid);
    const ops = [];
    deleteOp(ops, 'payments', paymentId);
    logOp(ops, ctx, 'xoa', 'payment', paymentId, pid,
      `Xoá khoản thu ${money(pay.amount)} phòng ${roomLabel(pay.room_id)} ngày ${dmy(pay.date)}`);
    return { ops };
  }

  // ------------------------------------------------------------------ thu chi
  function parseTransaction(b) {
    const kind = text(b.type, 5);
    if (kind !== 'thu' && kind !== 'chi') throw new ApiError(400, 'Vui lòng chọn loại Thu hoặc Chi.');
    const roomId = ident(b.room_id, 'phòng');
    let propertyId;
    if (roomId) {
      propertyId = roomPropertyId(roomId);
      if (propertyId === null) throw new ApiError(400, 'Phòng không tồn tại.');
    } else {
      propertyId = ident(b.property_id, 'nhà'); // để trống = khoản chung của các nhà
      if (propertyId && !get('properties', propertyId)) throw new ApiError(400, 'Nhà không tồn tại.');
    }
    const content = text(b.content, 300);
    if (!content) throw new ApiError(400, 'Vui lòng nhập nội dung.');
    const date = dateStr(b.date, 'ngày', { required: true });
    const category = text(b.category, 50) || 'Khác';
    const amount = integer(b.amount, 'số tiền', { required: true, minimum: 1 });
    return { date, type: kind, property_id: propertyId || null, room_id: roomId || null, category, content, amount,
      note: text(b.note, 500) };
  }

  function txSummary(verb, data) {
    const kind = data.type === 'thu' ? 'thu' : 'chi';
    const where = data.room_id ? ` phòng ${roomLabel(data.room_id)}` : '';
    return `${verb} khoản ${kind} ${money(data.amount)}: ${data.content}${where}`;
  }

  function txCreate(ctx, b) {
    const data = parseTransaction(b);
    allow(ctx, data.property_id);
    const ops = [];
    const id = insertOp(ops, 'transactions', { ...data, created_by: ctx.userId });
    logOp(ops, ctx, 'them', 'transaction', id, data.property_id, txSummary('Ghi', data));
    return { ops, result: { id } };
  }

  function txUpdate(ctx, b, txId) {
    const old = getOr404('transactions', txId, 'khoản thu chi');
    allow(ctx, old.property_id);
    ownOrOwner(ctx, old.created_by, 'khoản thu chi');
    const data = parseTransaction(b);
    allow(ctx, data.property_id);
    const ops = [];
    updateOp(ops, 'transactions', txId, data);
    logOp(ops, ctx, 'sua', 'transaction', txId, data.property_id, txSummary('Sửa', data));
    return { ops };
  }

  function txDelete(ctx, b, txId) {
    const old = getOr404('transactions', txId, 'khoản thu chi');
    allow(ctx, old.property_id);
    const ops = [];
    deleteOp(ops, 'transactions', txId);
    logOp(ops, ctx, 'xoa', 'transaction', txId, old.property_id, txSummary('Xoá', old));
    return { ops };
  }

  // ------------------------------------------------------------------ nhà, cài đặt
  function slugify(value) {
    const s = asciiFold(value.toLowerCase().normalize('NFD').replace(/đ/g, 'd'));
    return s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'dv';
  }

  function parsePropertySettings(b) {
    const updates = {};
    if (isDict(b.prices)) {
      const p = b.prices;
      updates.prices = {
        electricity: integer(p.electricity, 'đơn giá điện', { minimum: 0, def: 0 }),
        water: integer(p.water, 'đơn giá nước', { minimum: 0, def: 0 }),
      };
    }
    if (Array.isArray(b.services)) {
      const services = [];
      const used = new Set();
      for (const s of b.services.slice(0, 30)) {
        if (!isDict(s)) continue;
        const name = text(s.name, 50);
        if (!name) continue;
        let sid = text(s.id, 40) || slugify(name);
        const base = sid;
        let n = 2;
        while (used.has(sid)) {
          sid = `${base}-${n}`;
          n += 1;
        }
        used.add(sid);
        services.push({ id: sid, name, price: integer(s.price, `đơn giá "${name}"`, { minimum: 0, def: 0 }),
          per: s.per === 'person' ? 'person' : 'room' });
      }
      updates.services = services;
    }
    if (isDict(b.bank)) {
      const p = b.bank;
      updates.bank = {
        bin: text(p.bin, 10).replace(/\D/g, ''),
        bank_name: text(p.bank_name, 100),
        account: text(p.account, 40).replace(/\s/g, ''),
        holder: text(p.holder, 100),
      };
    }
    if (isDict(b.invoice)) {
      const p = b.invoice;
      const rounding = text(p.rounding, 20);
      updates.invoice = {
        rounding: ROUNDING_MODES.includes(rounding) ? rounding : 'none',
        footer: text(p.footer, 500),
        show_qr: pyBool(p.show_qr),
        transfer_note: text(p.transfer_note, 60) || DEFAULT_TRANSFER_NOTE,
      };
    }
    return updates;
  }

  function parsePropertyInfo(b, propertyId = null) {
    const name = text(b.name, 100);
    if (!name) throw new ApiError(400, 'Vui lòng nhập tên nhà.');
    const others = new Set(all('properties').filter((p) => p.id !== (propertyId || 0)).map((p) => p.code.toUpperCase()));
    let code = asciiFold(text(b.code, 20)).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!code) code = codeFromName(name, others);
    if (!PROPERTY_CODE_RE.test(code)) throw new ApiError(400, 'Mã nhà gồm 1 đến 6 chữ cái không dấu hoặc chữ số, VD: VP.');
    if (others.has(code)) throw new ApiError(409, `Mã nhà "${code}" đã được dùng cho nhà khác.`);
    const info = { name, code, address: text(b.address, 200), phone: text(b.phone, 30), owner: text(b.owner, 100),
      note: text(b.note, 500) };
    if (has(b, 'ward')) info.ward = text(b.ward, 100);
    if (has(b, 'province')) info.province = text(b.province, 100);
    return info;
  }

  // Số định danh của chủ nhà (chủ sở hữu chỗ ở, cho tờ khai tạm trú) nằm ở config/private:
  // chỉ chủ nhà đọc được, người quản lý không thấy.
  function ownerIdOp(ops, b, propertyId) {
    if (!has(b, 'owner_id_number')) return;
    const value = String(b.owner_id_number ?? '').replace(/\s/g, '');
    if (value && !ID_NUMBER_RE.test(value)) throw new ApiError(400, 'Số định danh (CCCD) của chủ nhà gồm 12 chữ số.');
    const data = { ...(store.config('private') || {}) };
    delete data.updated_at;
    const ownerIds = { ...(data.owner_id_numbers || {}) };
    if (value) ownerIds[String(propertyId)] = value;
    else delete ownerIds[String(propertyId)];
    data.owner_id_numbers = ownerIds;
    ops.push({ type: 'set', col: 'config', key: 'private', data });
  }

  // Cài đặt cho nhà mới: chép từ nhà mẫu (mặc định là nhà đầu tiên); copyFrom = 0 là để trống.
  function newPropertySettings(copyFrom) {
    if (copyFrom === 0) return mergePropertySettings({});
    let src = copyFrom ? getProperty(copyFrom) : null;
    if (!src) {
      const first = sortedProperties()[0];
      src = first ? getProperty(first.id) : null;
    }
    const settings = {};
    if (src) for (const k of PROPERTY_SETTING_KEYS) settings[k] = structuredClone(src.settings[k]);
    const inv = settings.invoice;
    if (inv && !(inv.transfer_note || '').includes('{nha}')) settings.invoice = { ...inv, transfer_note: DEFAULT_TRANSFER_NOTE };
    return settings;
  }

  function propertyCreate(ctx, b) {
    const info = parsePropertyInfo(b);
    const settings = newPropertySettings(ident(b.copy_from, 'nhà mẫu'));
    Object.assign(settings, parsePropertySettings(b));
    const sort = all('properties').reduce((m, p) => Math.max(m, p.sort ?? 0), 0) + 1;
    const ops = [];
    const id = insertOp(ops, 'properties', { ...info, settings, sort });
    ownerIdOp(ops, b, id);
    summaryOp(ops, { property_count: all('properties').length + 1 });
    logOp(ops, ctx, 'them', 'property', id, id, `Thêm nhà ${info.name} (mã ${info.code})`);
    return { ops, result: { id, code: info.code } };
  }

  function propertyUpdate(ctx, b, propertyId) {
    const prop = getOr404('properties', propertyId, 'nhà');
    allow(ctx, propertyId);
    const data = {};
    if (has(b, 'name')) Object.assign(data, parsePropertyInfo(b, propertyId));
    if (has(b, 'active')) {
      const active = pyBool(b.active);
      if (!active) {
        if (!all('properties').some((p) => p.active && p.id !== propertyId)) {
          throw new ApiError(400, 'Cần ít nhất một nhà đang dùng.');
        }
        const roomIds = new Set(all('rooms').filter((r) => r.property_id === propertyId).map((r) => r.id));
        const living = all('tenants').filter((t) => roomIds.has(t.room_id) && t.status === 'active').length;
        if (living) {
          throw new ApiError(400, `Nhà này còn ${living} người đang thuê. Hãy trả phòng cho họ trước khi ngừng dùng nhà.`);
        }
      }
      data.active = active;
    }
    if (has(b, 'sort')) data.sort = integer(b.sort, 'thứ tự', { def: 0 });
    const settings = parsePropertySettings(b);
    const ops = [];
    const update = { ...data };
    if (Object.keys(settings).length) {
      const current = structuredClone(prop.settings && typeof prop.settings === 'object' ? prop.settings : {});
      for (const [key, value] of Object.entries(settings)) if (PROPERTY_SETTING_KEYS.includes(key)) current[key] = value;
      update.settings = current;
    }
    if (Object.keys(update).length) updateOp(ops, 'properties', propertyId, update);
    ownerIdOp(ops, b, propertyId);
    const name = data.name || prop.name;
    if (has(data, 'active') && data.active !== Boolean(prop.active)) {
      logOp(ops, ctx, 'sua', 'property', propertyId, propertyId, `${data.active ? 'Dùng lại' : 'Ngừng dùng'} nhà ${name}`);
    }
    const infoChanged = Object.keys(data).some((k) => k !== 'active' && k !== 'sort');
    if (infoChanged || Object.keys(settings).length) {
      const groups = { prices: 'đơn giá', services: 'phí dịch vụ', bank: 'tài khoản nhận tiền', invoice: 'mẫu hoá đơn' };
      const parts = (infoChanged ? ['thông tin nhà'] : []).concat(Object.keys(settings).filter((k) => groups[k]).map((k) => groups[k]));
      logOp(ops, ctx, 'sua', 'property', propertyId, propertyId, `Sửa ${parts.join(', ')} của nhà ${name}`);
    }
    return { ops };
  }

  function propertyDelete(ctx, b, propertyId) {
    const p = getOr404('properties', propertyId, 'nhà');
    allow(ctx, propertyId);
    if (all('rooms').some((r) => r.property_id === propertyId) || all('transactions').some((t) => t.property_id === propertyId)) {
      throw new ApiError(409, `Nhà ${p.name} đã có phòng hoặc khoản thu chi nên không xoá được. `
        + 'Bạn có thể chọn "Ngừng dùng" để ẩn nhà này.');
    }
    if (!all('properties').some((x) => x.active && x.id !== propertyId)) throw new ApiError(400, 'Cần ít nhất một nhà đang dùng.');
    const ops = [];
    deleteOp(ops, 'properties', propertyId);
    summaryOp(ops, { property_count: all('properties').length - 1 });
    logOp(ops, ctx, 'xoa', 'property', propertyId, null, `Xoá nhà ${p.name}`);
    // Bỏ nhà đã xoá khỏi danh sách nhà được giao của người quản lý.
    let touched = false;
    const members = all('members').map((m) => {
      if (m.role !== 'manager' || !(m.property_ids || []).includes(propertyId)) return m;
      touched = true;
      const property_ids = m.property_ids.filter((i) => i !== propertyId);
      updateOp(ops, 'members', m.email, { property_ids });
      return { ...m, property_ids };
    });
    if (touched) peopleOp(ops, members);
    return { ops };
  }

  // Cài đặt dùng chung cho mọi nhà. Cài đặt riêng của nhà sửa qua /api/properties/:id.
  function settingsUpdate(ctx, b) {
    const updates = {};
    if (Array.isArray(b.categories)) {
      const cats = [];
      for (const raw of b.categories.slice(0, 40)) {
        const c = text(raw, 50);
        if (c && !cats.includes(c)) cats.push(c);
      }
      updates.categories = cats.length ? cats : ['Khác'];
    }
    if (isDict(b.alerts)) {
      const days = integer(b.alerts.contract_days, 'số ngày báo trước', { minimum: 1, def: 30 });
      updates.alerts = { contract_days: Math.min(days, 365) };
    }
    const ops = [];
    if (Object.keys(updates).length) {
      ops.push({ type: 'set', col: 'config', key: 'settings', data: { ...(store.config('settings') || {}), ...updates } });
      const names = { categories: 'hạng mục thu chi', alerts: 'nhắc hạn hợp đồng' };
      logOp(ops, ctx, 'sua', 'settings', null, null, 'Sửa ' + Object.keys(updates).map((k) => names[k]).join(', '));
    }
    return { ops };
  }

  // ------------------------------------------------------------------ người dùng (đăng nhập bằng Google)
  function parseMember(b, userId = null) {
    const name = text(b.name, 100);
    if (!name) throw new ApiError(400, 'Vui lòng nhập tên người quản lý.');
    const email = text(b.email, 100).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new ApiError(400, 'Email không hợp lệ, VD: ten@gmail.com.');
    const taken = get('members', email);
    if (taken && taken.id !== userId) throw new ApiError(409, `Email "${email}" đã có người dùng.`);
    const known = new Set(all('properties').map((p) => p.id));
    const raw = Array.isArray(b.property_ids) ? b.property_ids : [];
    const propertyIds = [...new Set(raw.filter((i) => /^\d+$/.test(pyStr(i)) && known.has(Number(i))).map(Number))]
      .sort((x, y) => x - y);
    if (!propertyIds.length) throw new ApiError(400, 'Vui lòng chọn ít nhất một nhà giao cho người này quản lý.');
    return { name, email, phone: text(b.phone, 30), property_ids: propertyIds };
  }

  function userHistory(userId) {
    return all('payments').some((p) => p.created_by === userId) || all('invoices').some((i) => i.created_by === userId)
      || all('transactions').some((t) => t.created_by === userId) || all('handovers').some((h) => h.user_id === userId);
  }

  function userCreate(ctx, b) {
    const data = parseMember(b);
    const { id, row } = newRow('members', { ...data, role: 'manager' });
    const ops = [{ type: 'set', col: 'members', key: data.email, data: row }];
    peopleOp(ops, [...all('members'), row]);
    logOp(ops, ctx, 'them', 'user', id, null, `Thêm người quản lý ${data.name} (${data.email})`);
    return { ops, result: { id } };
  }

  function userUpdate(ctx, b, userId) {
    const old = getUser(userId);
    if (!old) throw new ApiError(404, 'Không tìm thấy người quản lý.');
    const data = {};
    const notes = [];
    if (has(b, 'name')) {
      Object.assign(data, parseMember(b, userId));
      notes.push('thông tin');
    }
    if (has(b, 'active')) data.active = pyBool(b.active);
    if (!Object.keys(data).length) return { ops: [], result: { ok: true } };
    const row = { ...old, ...data };
    const ops = [];
    if (row.email !== old.email) {
      ops.push({ type: 'set', col: 'members', key: row.email, data: row });
      ops.push({ type: 'remove', col: 'members', key: old.email });
    } else {
      updateOp(ops, 'members', old.email, data);
    }
    peopleOp(ops, all('members').map((m) => (m.id === userId ? row : m)));
    const name = data.name || old.name;
    if (has(data, 'active') && data.active !== old.active) {
      logOp(ops, ctx, 'sua', 'user', userId, null, `${data.active ? 'Mở lại' : 'Khoá'} tài khoản của ${name}`);
    }
    if (notes.length) logOp(ops, ctx, 'sua', 'user', userId, null, `Sửa ${notes.join(' và ')} của ${name}`);
    return { ops };
  }

  function userDelete(ctx, b, userId) {
    const u = getUser(userId);
    if (!u) throw new ApiError(404, 'Không tìm thấy người quản lý.');
    if (userHistory(userId)) {
      throw new ApiError(409, `${u.name} đã thu tiền hoặc ghi sổ nên không xoá được. `
        + 'Hãy khoá tài khoản để người này không đăng nhập được nữa.');
    }
    const ops = [{ type: 'remove', col: 'members', key: u.email }];
    peopleOp(ops, all('members').filter((m) => m.id !== userId));
    logOp(ops, ctx, 'xoa', 'user', userId, null, `Xoá người quản lý ${u.name}`);
    return { ops };
  }

  async function activityList(ctx, b, query) {
    const limit = Math.min(integer(query.get('limit'), 'số dòng', { minimum: 1, def: 200 }), 1000);
    const before = ident(query.get('before'), 'mốc');
    const user = query.get('user');
    const filter = { limit: limit + 1, before: before || null, user: null, propertyId: null };
    if (user === 'owner') filter.user = 'owner';
    else if (user && /^\d+$/.test(user)) filter.user = Number(user);
    const prop = ident(query.get('property_id'), 'nhà');
    if (prop) filter.propertyId = prop;
    const rows = await store.activity(filter);
    return { items: rows.slice(0, limit), more: rows.length > limit };
  }

  // ------------------------------------------------------------------ nộp tiền
  // Người quản lý báo đã nộp tiền cho chủ (chờ chủ xác nhận). Chủ nhà ghi thay thì coi như đã nhận.
  function handoverCreate(ctx, b) {
    let userId;
    if (ctx.user) userId = ctx.userId;
    else {
      userId = ident(b.user_id, 'người quản lý', { required: true });
      if (!getUser(userId)) throw new ApiError(400, 'Người quản lý không tồn tại.');
    }
    const amount = integer(b.amount, 'số tiền', { required: true, minimum: 1 });
    const date = dateStr(b.date, 'ngày nộp', { required: true });
    const note = text(b.note, 300);
    const status = ctx.user ? 'pending' : 'confirmed';
    const name = getUser(userId)?.name ?? ctx.actor;
    const ops = [];
    const id = insertOp(ops, 'handovers', { user_id: userId, amount, date, note, status,
      confirmed_at: ctx.user ? null : clock.minute() });
    logOp(ops, ctx, 'nop-tien', 'handover', id, null, ctx.user
      ? `${name} báo đã nộp ${money(amount)} cho chủ nhà`
      : `Chủ nhà ghi đã nhận ${money(amount)} từ ${name}`);
    return { ops, result: { id } };
  }

  function handoverConfirm(ctx, b, handoverId) {
    const h = getOr404('handovers', handoverId, 'lần nộp tiền');
    if (h.status === 'confirmed') return { ops: [], result: { ok: true } };
    const name = getUser(h.user_id)?.name ?? '';
    const ops = [];
    updateOp(ops, 'handovers', handoverId, { status: 'confirmed', confirmed_at: clock.minute() });
    logOp(ops, ctx, 'nop-tien', 'handover', handoverId, null, `Chủ nhà xác nhận đã nhận ${money(h.amount)} từ ${name}`);
    return { ops, result: { ok: true } };
  }

  function handoverDelete(ctx, b, handoverId) {
    const h = getOr404('handovers', handoverId, 'lần nộp tiền');
    if (!ctx.isOwner && (h.user_id !== ctx.userId || h.status !== 'pending')) {
      throw new ApiError(403, 'Bạn chỉ huỷ được lần nộp tiền chủ nhà chưa xác nhận.');
    }
    const name = getUser(h.user_id)?.name ?? '';
    const ops = [];
    deleteOp(ops, 'handovers', handoverId);
    logOp(ops, ctx, 'xoa', 'handover', handoverId, null, `Huỷ lần nộp ${money(h.amount)} của ${name}`);
    return { ops, result: { ok: true } };
  }

  // ------------------------------------------------------------------ Excel, sao lưu, khôi phục
  function exportState(propertyId) {
    let state = computeState({
      rooms: all('rooms'), tenants: all('tenants'), invoices: all('invoices'),
      payments: all('payments'), transactions: all('transactions'),
    });
    state.properties = sortedProperties().map((p) => ({ ...p, settings: mergePropertySettings(p.settings),
      active: Boolean(p.active) }));
    if (propertyId) state = filterState(state, new Set([propertyId]));
    return state;
  }

  function exportXlsx(ctx, b, query) {
    const propertyId = ident(query.get('property_id'), 'nhà');
    let suffix = '';
    if (propertyId) {
      const p = getOr404('properties', propertyId, 'nhà');
      suffix = `-${p.code.toLowerCase()}`;
    }
    const today = clock.today();
    const [y, m, d] = today.split('-');
    const [hh, mm] = clock.minute().slice(11, 16).split(':');
    const data = buildWorkbook(exportState(propertyId), `${d}/${m}/${y} ${hh}:${mm}`);
    return { result: { filename: `nha-tro${suffix}-${y}${m}${d}.xlsx`, data } };
  }

  const BACKUP_COLS = ['properties', 'rooms', 'tenants', 'invoices', 'payments', 'transactions', 'handovers', 'readings'];
  const DROP_FIELDS = new Set(['updated_at', 'created_at', 'deleted', 'last_login', 'at']);
  const cleanDoc = (row) => Object.fromEntries(Object.entries(row).filter(([k]) => !DROP_FIELDS.has(k)));
  const docKey = (col, row) => (col === 'readings' ? readingKey(row.room_id, row.period) : String(row.id));

  // Toàn bộ dữ liệu (trừ nhật ký) thành một file JSON. Ghi lại lúc sao lưu để app nhắc khi lâu chưa tải.
  function backup(ctx) {
    const collections = {};
    // Sắp xếp cố định để hai lần sao lưu cùng dữ liệu ra cùng một file.
    for (const col of BACKUP_COLS) {
      collections[col] = all(col).map(cleanDoc).sort((x, y) => cmp(x.id ?? 0, y.id ?? 0) || cmp(docKey(col, x), docKey(col, y)));
    }
    collections.members = all('members').map(cleanDoc).sort((x, y) => cmp(x.email, y.email));
    collections.config = {};
    for (const name of ['settings', 'people', 'summary', 'private']) {
      const c = store.config(name);
      if (c) collections.config[name] = cleanDoc(c);
    }
    const now = clock.minute();
    const ops = [];
    summaryOp(ops, { last_backup: now });
    const [y, m, d] = clock.today().split('-');
    return {
      ops,
      result: {
        filename: `sao-luu-nha-tro-${y}${m}${d}.json`,
        backup: { app: 'nhatro', format: 1, version: APP_VERSION, exported_at: now, collections },
      },
    };
  }

  function checkBackup(bk) {
    const bad = (why) => new ApiError(400, `File sao lưu không hợp lệ: ${why}.`);
    if (!isDict(bk) || bk.app !== 'nhatro' || bk.format !== 1 || !isDict(bk.collections)) {
      throw bad('không phải file sao lưu của app này');
    }
    const c = bk.collections;
    for (const col of [...BACKUP_COLS, 'members']) {
      if (!Array.isArray(c[col]) || !c[col].every(isDict)) throw bad(`thiếu phần ${col}`);
    }
    for (const col of BACKUP_COLS) {
      for (const row of c[col]) {
        if (col === 'readings') {
          if (!Number.isSafeInteger(row.room_id) || !PERIOD_RE.test(String(row.period))) throw bad('chỉ số điện nước sai');
        } else if (!Number.isSafeInteger(row.id)) throw bad(`mã số trong ${col} sai`);
      }
    }
    for (const m of c.members) {
      if (!EMAIL_RE.test(String(m.email || '')) || !['owner', 'manager'].includes(m.role)) throw bad('người dùng sai');
    }
    if (!c.properties.length) throw bad('không có nhà nào');
    if (c.config !== undefined && !isDict(c.config)) throw bad('cài đặt sai');
  }

  // Thay toàn bộ dữ liệu bằng file sao lưu. Bản ghi không có trong file được đánh dấu xoá.
  // Giữ nguyên tài khoản của chủ nhà đang dùng để không tự khoá mình.
  function restore(ctx, b) {
    checkBackup(b);
    const c = b.collections;
    const ops = [];
    for (const col of BACKUP_COLS) {
      const keep = new Set();
      for (const row of c[col]) {
        const key = docKey(col, row);
        keep.add(key);
        ops.push({ type: 'set', col, key, data: cleanDoc(row) });
      }
      for (const row of all(col)) if (!keep.has(docKey(col, row))) deleteOp(ops, col, docKey(col, row));
    }
    const me = (ctx.email || '').toLowerCase();
    const members = [];
    const keepEmails = new Set([me]);
    for (const m of c.members) {
      const email = String(m.email).toLowerCase();
      if (email === me) continue;
      keepEmails.add(email);
      const row = { ...DEFAULTS.members, ...cleanDoc(m), email, property_ids: (m.property_ids || []).map(Number),
        active: Boolean(m.active) };
      members.push(row);
      ops.push({ type: 'set', col: 'members', key: email, data: row });
    }
    for (const m of all('members')) if (!keepEmails.has(m.email)) ops.push({ type: 'remove', col: 'members', key: m.email });
    const settings = isDict(c.config?.settings) ? cleanDoc(c.config.settings) : {};
    ops.push({ type: 'set', col: 'config', key: 'settings', data: settings });
    // Bản sao lưu cũ (trước khi có số định danh chủ nhà) thì giữ nguyên số đang có.
    if (isDict(c.config?.private)) ops.push({ type: 'set', col: 'config', key: 'private', data: cleanDoc(c.config.private) });
    peopleOp(ops, members);
    summaryOp(ops, { property_count: c.properties.length });
    logOp(ops, ctx, 'khoi-phuc', 'backup', null, null,
      `Khôi phục dữ liệu từ bản sao lưu ngày ${String(b.exported_at || '').slice(0, 10)}: ${c.properties.length} nhà, `
      + `${c.rooms.length} phòng, ${c.invoices.length} hoá đơn`);
    return { ops, result: { ok: true, counts: Object.fromEntries(BACKUP_COLS.map((col) => [col, c[col].length])) } };
  }

  // ------------------------------------------------------------------ điều phối
  const ROUTES = [
    ['GET', /^\/api\/state$/, (ctx) => ({ result: buildState(ctx) })],
    ['POST', /^\/api\/rooms$/, roomCreate, { ownerOnly: true }],
    ['PUT', /^\/api\/rooms\/(\d+)$/, roomUpdate, { ownerOnly: true }],
    ['DELETE', /^\/api\/rooms\/(\d+)$/, roomDelete, { ownerOnly: true }],
    ['POST', /^\/api\/tenants$/, tenantCreate],
    ['PUT', /^\/api\/tenants\/(\d+)$/, tenantUpdate],
    ['DELETE', /^\/api\/tenants\/(\d+)$/, tenantDelete, { ownerOnly: true }],
    ['POST', /^\/api\/tenants\/(\d+)\/moveout$/, tenantMoveout],
    ['POST', /^\/api\/invoices$/, invoiceCreate],
    ['PUT', /^\/api\/readings$/, readingsSave],
    ['PUT', /^\/api\/invoices\/(\d+)$/, invoiceUpdate],
    ['DELETE', /^\/api\/invoices\/(\d+)$/, invoiceDelete, { ownerOnly: true }],
    ['POST', /^\/api\/payments$/, paymentCreate],
    ['PUT', /^\/api\/payments\/(\d+)$/, paymentUpdate],
    ['DELETE', /^\/api\/payments\/(\d+)$/, paymentDelete, { ownerOnly: true }],
    ['POST', /^\/api\/transactions$/, txCreate],
    ['PUT', /^\/api\/transactions\/(\d+)$/, txUpdate],
    ['DELETE', /^\/api\/transactions\/(\d+)$/, txDelete, { ownerOnly: true }],
    ['POST', /^\/api\/properties$/, propertyCreate, { ownerOnly: true }],
    ['PUT', /^\/api\/properties\/(\d+)$/, propertyUpdate, { ownerOnly: true }],
    ['DELETE', /^\/api\/properties\/(\d+)$/, propertyDelete, { ownerOnly: true }],
    ['PUT', /^\/api\/settings$/, settingsUpdate, { ownerOnly: true }],
    ['POST', /^\/api\/users$/, userCreate, { ownerOnly: true }],
    ['PUT', /^\/api\/users\/(\d+)$/, userUpdate, { ownerOnly: true }],
    ['DELETE', /^\/api\/users\/(\d+)$/, userDelete, { ownerOnly: true }],
    ['GET', /^\/api\/activity$/, null, { ownerOnly: true, async: activityList }],
    ['POST', /^\/api\/handovers$/, handoverCreate],
    ['POST', /^\/api\/handovers\/(\d+)\/confirm$/, handoverConfirm, { ownerOnly: true }],
    ['DELETE', /^\/api\/handovers\/(\d+)$/, handoverDelete],
    ['GET', /^\/api\/export\.xlsx$/, exportXlsx, { ownerOnly: true }],
    ['GET', /^\/api\/backup$/, backup, { ownerOnly: true }],
    ['POST', /^\/api\/restore$/, restore, { ownerOnly: true }],
  ];

  let queue = Promise.resolve();

  // Xử lý một yêu cầu: trả về { status, body } như máy chủ cũ. Các yêu cầu chạy lần lượt.
  async function handle(method, url, body, ident) {
    const run = queue.then(() => dispatch(method, url, body, ident));
    queue = run.catch(() => {});
    return run;
  }

  async function dispatch(method, url, body, ident) {
    try {
      const u = new URL(url, 'http://app.local');
      const path = decodeURIComponent(u.pathname);
      const ctx = makeCtx(ident);
      if (!ident) throw new ApiError(401, 'Vui lòng đăng nhập để truy cập.');
      for (const [m, rx, fn, opts = {}] of ROUTES) {
        if (m !== method) continue;
        const match = rx.exec(path);
        if (!match) continue;
        if (opts.ownerOnly && !ctx.isOwner) throw new ApiError(403, 'Chỉ chủ nhà mới làm được việc này.');
        const b = body === undefined || body === null ? {} : body;
        if (!isDict(b)) throw new ApiError(400, 'Dữ liệu gửi lên không hợp lệ.');
        const args = match.slice(1).map(Number);
        if (opts.async) return { status: 200, body: await opts.async(ctx, b, u.searchParams) };
        const { ops = [], result } = fn(ctx, b, ...args, u.searchParams);
        if (ops.length) await store.commit(ops);
        const out = typeof result === 'function' ? result() : result;
        return { status: 200, body: out === undefined || out === null ? { ok: true } : out };
      }
      throw new ApiError(404, 'Không tìm thấy chức năng yêu cầu.');
    } catch (e) {
      if (e instanceof ApiError) return { status: e.status, body: { error: e.message, ...(e.extra || {}) } };
      throw e;
    }
  }

  return { handle, buildState };
}
