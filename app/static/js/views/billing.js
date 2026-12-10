// Hoá đơn hằng tháng: ghi chỉ số điện nước, lập hoá đơn hàng loạt, theo dõi thu tiền.
//
// Chỉ số điện nước gõ vào được giữ ngay trên máy đang dùng rồi lưu vào app (trên máy tính chạy app).
// Nhờ vậy ghi trên điện thoại ở nhà trọ thì máy nào mở app cũng thấy, kể cả khi chưa lập hoá đơn.
// Mất mạng: số vẫn giữ trên máy đang dùng và tự lưu lại khi có mạng.
import { api } from '../api.js';
import {
  byRoomCode, emptyState, groupByHouse, houseHead, latestPeriod, pageHead, readingsProgress, roomCell,
  roomsMissingInvoice, statusChip, usage,
} from '../common.js';
import { computeTotal, openInvoiceForm, openPayment, printInvoices } from '../invoice.js';
import {
  S, currentProp, defaultFees, hasPeople, invoiceOccupants, mainTenant, personName, previousReadings, propSettings,
  refresh, room, roomInvoices, roomLabel, roomSettings, savedReading, showHouse,
} from '../store.js';
import { bindPeriodPicker, confirmBox, icon, periodPicker, seg, showError, toast } from '../ui.js';
import { currentPeriod, esc, money, num, parseReading, periodLabel, shiftPeriod, sum, todayISO, vnd } from '../util.js';

export const title = (route) => `Hoá đơn${route.id ? ` tháng ${periodLabel(route.id)}` : ''}`;

const view = { period: null, filter: 'all', routeKey: null, issueDate: null };
// jump: dùng hơn mọi tháng ít nhất chừng này mới nhắc "kiểm tra lại"; cap: mức nhắc khi chưa có tháng nào để so.
const METERS = [
  { m: 'elec', label: 'Điện', unit: 'kWh', jump: 60, cap: 1000 },
  { m: 'water', label: 'Nước', unit: 'm³', jump: 10, cap: 100 },
];
const mobile = window.matchMedia('(max-width: 820px)');
let currentEl = null;

mobile.addEventListener('change', () => { if (currentEl?.isConnected) draw(currentEl); });

export function render(el, route) {
  if (route.key !== view.routeKey) {
    view.routeKey = route.key;
    if (route.query.get('loc') === 'chua-thu') view.filter = 'unpaid';
  }
  if (route.id && /^\d{4}-(0[1-9]|1[0-2])$/.test(route.id)) view.period = route.id;
  if (!view.period) view.period = latestPeriod() || currentPeriod();
  currentEl = el;
  prunePending();
  draw(el);
  bind(el);
  // Số còn giữ trên máy này (gõ lúc mất mạng, hoặc từ bản app trước): lưu nốt vào app.
  sendNow();
}

function currentInvoices() {
  return S().invoices.filter((i) => i.period === view.period).sort(byRoomCode);
}

/** Gắn sự kiện một lần cho khung màn hình (draw() chỉ thay nội dung bên trong). */
function bind(el) {
  el.addEventListener('input', (e) => {
    const input = e.target.closest('[data-f]');
    if (input) {
      const rid = Number(input.closest('[data-room]').dataset.room);
      setPending(dkey(view.period, rid), input.dataset.f, input.value);
      updateRow(el, rid);
      updateFoot(el);
    } else if (e.target.matches('[data-issue]')) {
      view.issueDate = e.target.value;
    }
  });
  // Rời ô: lưu ngay, và hiện lỗi đã tạm ẩn trong lúc đang gõ dở.
  el.addEventListener('focusout', (e) => {
    const input = e.target.closest?.('[data-f]');
    const host = input?.closest('[data-room]');
    if (!host) return;
    const rid = Number(host.dataset.room);
    if (timers.has(dkey(view.period, rid))) sendNow(dkey(view.period, rid));
    updateRow(el, rid);
  });
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('[data-f]')) return;
    e.preventDefault();
    // Enter: sang ô "số mới" kế tiếp (bỏ qua ô số cũ đã có số).
    const inputs = [...el.querySelectorAll('input[data-f]')];
    const next = inputs.slice(inputs.indexOf(e.target) + 1)
      .find((x) => x.dataset.f.endsWith('_new') || !x.value.trim());
    if (next) { next.focus(); next.select(); } else el.querySelector('[data-act=create]')?.focus();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'create') createInvoices(el, b);
    else if (b.dataset.act === 'single') openInvoiceForm({ period: view.period });
    else if (b.dataset.act === 'print') printInvoices(filterInvoices(currentInvoices()));
    else if (b.dataset.edit) editOld(b);
    else if (b.dataset.pay) openPayment(Number(b.dataset.pay));
    else if (b.dataset.value && b.closest('[data-seg=filter]')) {
      view.filter = b.dataset.value;
      draw(el);
    }
  });
}

// ---------------------------------------------------------------------------
// Lưu chỉ số đang ghi vào app
// ---------------------------------------------------------------------------
// `pending`: các ô đã gõ trên máy này mà app chưa nhận (đang lưu, hoặc mất mạng), theo khoá "kỳ|id phòng".
// Giữ trong localStorage nên đóng trang, hết pin cũng không mất; mở lại trang sẽ lưu tiếp.
const PENDING_KEY = 'nhatro.meter-drafts';
const SAVE_DELAY = 700;
const RETRY_DELAY = 15000;
const pending = loadPending();
const timers = new Map();   // khoá -> hẹn giờ lưu (đợi gõ xong)
const sending = new Set();  // khoá đang gửi
const again = new Set();    // khoá vừa gõ thêm trong lúc đang gửi: gửi tiếp khi xong
const failed = new Map();   // khoá -> { retry: true } khi mất kết nối; { retry: false, message } khi app từ chối
let retryTimer = null;

function loadPending() {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY)) || {}; } catch { return {}; }
}
function savePending() {
  try { localStorage.setItem(PENDING_KEY, JSON.stringify(pending)); } catch { /* bộ nhớ đầy hoặc bị chặn */ }
}
const dkey = (period, roomId) => `${period}|${roomId}`;
const hasPending = (k) => Boolean(pending[k] && Object.keys(pending[k]).length);

/** Ghi nhận một ô vừa gõ; lưu vào app khi ngừng gõ một chút. */
function setPending(k, f, value) {
  pending[k] = { ...(pending[k] || {}), [f]: value };
  savePending();
  clearTimeout(timers.get(k));
  timers.set(k, setTimeout(() => { timers.delete(k); send(k); }, SAVE_DELAY));
  paintSync(k);
}

/** Lưu ngay các ô đang chờ của một phòng; không truyền khoá thì của mọi phòng. */
function sendNow(k = null) {
  for (const key of k ? [k] : Object.keys(pending)) {
    const waiting = timers.has(key);
    clearTimeout(timers.get(key));
    timers.delete(key);
    if (!sending.has(key)) send(key);
    else if (waiting) again.add(key);
  }
}

/** Vừa mở app: lưu nốt số điện nước còn giữ trên máy này (gõ lúc mất mạng), ở trang nào cũng vậy. */
export function sendPendingReadings() {
  prunePending();
  sendNow();
}

async function send(k) {
  if (sending.has(k)) { again.add(k); return; }
  if (!hasPending(k)) return;
  const [period, rid] = k.split('|');
  const roomId = Number(rid);
  const values = { ...pending[k] };
  sending.add(k);
  paintSync(k);
  try {
    const res = await api.put('/api/readings', { room_id: roomId, period, values }, { keepalive: true });
    failed.delete(k);
    // Bỏ các ô đã lưu xong, trừ ô vừa được gõ lại trong lúc đang gửi.
    const cur = pending[k] || {};
    for (const [f, v] of Object.entries(values)) if (cur[f] === v) delete cur[f];
    if (Object.keys(cur).length) pending[k] = cur; else delete pending[k];
    savePending();
    keepReading(period, roomId, res?.reading || null);
  } catch (err) {
    if (err.status === 409 && err.data?.code === 'invoiced') {
      // Phòng vừa được lập hoá đơn (trên máy khác): số đang ghi không cần nữa.
      delete pending[k];
      savePending();
      failed.delete(k);
    } else if (!err.status || err.status >= 500) {
      // Mất mạng hoặc app trên máy tính đang tắt: giữ số trên máy này, lát nữa lưu lại.
      failed.set(k, { retry: true });
    } else {
      failed.set(k, { retry: false, message: err.status === 401 ? 'cần đăng nhập lại' : err.message });
    }
  } finally {
    sending.delete(k);
    if (again.delete(k)) send(k);
    else if ([...failed.values()].some((x) => x.retry)) scheduleRetry();
    paintSync(k);
  }
}

function retryFailed() {
  for (const [k, x] of [...failed]) if (x.retry) send(k);
}
function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; retryFailed(); }, RETRY_DELAY);
}
window.addEventListener('online', retryFailed);
document.addEventListener('visibilitychange', () => {
  // Rời trang (chuyển ứng dụng, khoá màn hình): lưu ngay số vừa gõ. Quay lại: lưu nốt số chưa lưu được.
  if (document.visibilityState === 'hidden') sendNow();
  else retryFailed();
});

/** Cập nhật dữ liệu trên máy này theo số app vừa lưu (khỏi tải lại toàn bộ). */
function keepReading(period, roomId, reading) {
  const d = S();
  if (!d) return;
  d.readings = (d.readings || []).filter((x) => !(x.period === period && x.room_id === roomId));
  if (reading) d.readings.push(reading);
}

/** Bỏ số đang ghi của phòng đã có hoá đơn hoặc phòng không còn. */
function prunePending() {
  const d = S();
  let changed = false;
  for (const key of Object.keys(pending)) {
    const [period, rid] = key.split('|');
    const roomId = Number(rid);
    const done = d.all.invoices.some((i) => i.period === period && i.room_id === roomId);
    if (!d.roomById.has(roomId) || done || !hasPending(key)) {
      delete pending[key];
      failed.delete(key);
      changed = true;
    }
  }
  if (changed) savePending();
}

/** Trạng thái lưu của một phòng, hiện cạnh tên phòng. */
function syncInfo(period, roomId) {
  const k = dkey(period, roomId);
  if (timers.has(k) || sending.has(k)) return { text: 'Đang lưu…', cls: 'faint' };
  const f = failed.get(k);
  if (f) {
    return f.retry
      ? { text: 'Chưa lưu, sẽ thử lại', cls: 'warn-text' }
      : { text: `Không lưu được: ${f.message}`, cls: 'due-text' };
  }
  if (hasPending(k)) return { text: 'Chưa lưu', cls: 'warn-text' };
  const sv = savedReading(period, roomId);
  if (!sv) return { text: '', cls: '' };
  const who = hasPeople() ? `, ${personName(sv.updated_by)}` : '';
  return { text: `Đã lưu ${savedAt(sv.updated_at)}${who}`, cls: 'faint', ok: true };
}

/** "2026-12-10 10:05:31" -> "10:05" (hôm nay) hoặc "09/12 10:05". */
function savedAt(stamp) {
  const [date = '', time = ''] = String(stamp || '').split(' ');
  const hm = time.slice(0, 5);
  if (date === (S().meta?.today || todayISO())) return hm;
  const [, mo, dd] = date.split('-');
  return `${dd}/${mo} ${hm}`;
}

function paintSync(k) {
  const el = currentEl;
  if (!el?.isConnected) return;
  const [period, rid] = k.split('|');
  if (period === view.period) paintRowSync(el.querySelector(`[data-room="${rid}"]`), period, Number(rid));
  paintFootSync(el);
}

function paintRowSync(host, period, roomId) {
  const out = host?.querySelector('[data-out=sync]');
  if (!out) return;
  const s = syncInfo(period, roomId);
  out.className = `sync ${s.cls}`;
  out.innerHTML = s.text ? `${s.ok ? icon('check') : ''}${esc(s.text)}` : '';
}

function paintFootSync(el) {
  const note = el.querySelector('[data-out=foot-sync]');
  if (!note) return;
  const n = [...failed].filter(([k, x]) => x.retry && k.startsWith(`${view.period}|`)).length;
  note.hidden = !n;
  note.textContent = n
    ? `Mất kết nối với app: ${n} phòng chưa lưu được. Số đã gõ vẫn giữ trên máy này và tự lưu lại khi có mạng.`
    : '';
}

// ---------------------------------------------------------------------------
function draw(el) {
  const period = view.period;
  const missing = roomsMissingInvoice(period);
  const invs = currentInvoices();
  el.innerHTML = `
    ${pageHead({
      title: `Hoá đơn tháng ${periodLabel(period)}`,
      sub: 'Ghi chỉ số điện nước, lập hoá đơn và thu tiền',
      actions: `${periodPicker(period)}<button type="button" class="btn" data-act="single">${icon('plus')}Lập hoá đơn lẻ</button>`,
    })}
    ${meterSection(period, missing)}
    ${invoiceSection(period, invs)}`;

  bindPeriodPicker(el, (p) => { location.hash = `#/hoa-don/${p}`; });
  missing.forEach((r) => updateRow(el, r.id));
  if (missing.length) updateFoot(el);
}

// ---------------------------------------------------------------------------
// Ghi chỉ số điện nước
// ---------------------------------------------------------------------------
const digitCount = (x) => String(x ?? '').replace(/\D/g, '').length;

/** Số dùng trung bình của tối đa 3 hoá đơn gần nhất trước kỳ (null nếu chưa có). */
function typicalUse(roomId, period, m) {
  const list = roomInvoices(roomId).filter((i) => i.period < period)
    .sort((a, b) => (a.period < b.period ? 1 : a.period > b.period ? -1 : 0));
  const uses = [];
  for (const i of list) {
    const o = i[`${m}_old`];
    const n = i[`${m}_new`];
    if (o === null || o === undefined || n === null || n === undefined || n < o) continue;
    uses.push(n - o);
    if (uses.length === 3) break;
  }
  return uses.length ? sum(uses) / uses.length : null;
}

/**
 * Nhắc kiểm tra lại khi số dùng khác hẳn mọi tháng (thường do gõ nhầm, thừa hay thiếu một chữ số).
 * Trả về null, hoặc { text: câu đầy đủ, hint: phần so sánh ngắn để ghi dưới ô số }.
 */
function useWarning({ label, unit, jump, cap }, u, typical) {
  const name = label.toLowerCase();
  let hint = '';
  if (typical === null) hint = u > cap ? 'nhiều bất thường' : '';
  else if ((u >= typical * 3 && u - typical >= jump) || (typical >= jump / 2 && u <= typical / 5)) {
    hint = `mọi tháng khoảng ${num(Math.round(typical))} ${unit}`;
  }
  return hint ? { text: `${name} dùng ${num(u)} ${unit}, ${hint}`, hint } : null;
}

function rowState(r, period) {
  const t = mainTenant(r.id);
  const prev = previousReadings(r.id, period);
  const pd = pending[dkey(period, r.id)] || {};
  const sv = savedReading(period, r.id) || {};
  // Số đang gõ trên máy này > số đã lưu trong app > số mới của hoá đơn trước.
  const pick = (f, fallback) => pd[f] ?? sv[f] ?? fallback;
  const raw = {
    elec_old: pick('elec_old', prev.elec == null ? '' : num(prev.elec)),
    elec_new: pick('elec_new', ''),
    water_old: pick('water_old', prev.water == null ? '' : num(prev.water)),
    water_new: pick('water_new', ''),
  };
  // Số cũ lấy từ hoá đơn trước, chưa ai sửa: trên điện thoại chỉ hiện chữ, khỏi phải bấm qua.
  const oldFixed = {
    elec: prev.elec != null && pd.elec_old === undefined && sv.elec_old == null,
    water: prev.water != null && pd.water_old === undefined && sv.water_old == null,
  };
  const prices = roomSettings(r.id).prices || {};
  const v = {
    room_id: r.id,
    elec_old: parseReading(raw.elec_old), elec_new: parseReading(raw.elec_new), elec_price: prices.electricity || 0,
    water_old: parseReading(raw.water_old), water_new: parseReading(raw.water_new), water_price: prices.water || 0,
    rent: r.rent || 0, fees: defaultFees(r.id, invoiceOccupants(r.id, t?.id, period)), adjust: 0,
  };
  const c = computeTotal(v);
  const problem = { elec: '', water: '' };
  const lower = { elec: false, water: false };
  const warn = { elec: null, water: null };
  for (const meter of METERS) {
    const { m } = meter;
    const name = meter.label.toLowerCase();
    const o = v[`${m}_old`];
    const n = v[`${m}_new`];
    if (Number.isNaN(o) || Number.isNaN(n)) problem[m] = `số ${name} không hợp lệ`;
    else if (o !== null && n !== null && n < o) {
      problem[m] = `số ${name} mới nhỏ hơn số cũ`;
      lower[m] = true;
    } else if (o !== null && n !== null) warn[m] = useWarning(meter, n - o, typicalUse(r.id, period, m));
  }
  const problems = [problem.elec, problem.water].filter(Boolean);
  const missing = [];
  const entered = v.elec_new !== null || v.water_new !== null;
  if (entered) {
    if (v.elec_new === null) missing.push('số điện mới');
    else if (v.elec_old === null) missing.push('số điện cũ');
    if (v.water_new === null) missing.push('số nước mới');
    else if (v.water_old === null) missing.push('số nước cũ');
  }
  const warnings = METERS.map(({ m }) => warn[m]?.text).filter(Boolean);
  return {
    r, t, raw, oldFixed, v, c, entered, invalid: problems.length > 0, problems, problem, lower, missing, warn, warnings,
  };
}

function meterSection(period, missing) {
  const d = S();
  const occupied = d.rooms.filter((r) => r.status === 'occupied').length;
  if (!missing.length) {
    if (!occupied) return '';
    const isLatest = period >= (latestPeriod() || period);
    const next = shiftPeriod(period, 1);
    const prog = isLatest ? readingsProgress(next) : null;
    return `
      <div class="banner" style="background:var(--stamp-wash);border-color:#dccdee">
        <span class="paid-text">${icon('check')}</span>
        <div class="banner-body"><div class="banner-title">Các phòng đang thuê đều đã có hoá đơn tháng ${periodLabel(period)}</div>
          <p class="banner-text">${prog?.done ? `Tháng ${periodLabel(next)} đã ghi điện nước ${prog.done}/${prog.total} phòng. ` : ''}Theo dõi thu tiền ở danh sách bên dưới.</p></div>
        ${isLatest ? `<div class="banner-actions"><a class="btn sm" href="#/hoa-don/${next}">${icon('bolt')}${prog?.done ? 'Ghi tiếp' : 'Ghi'} điện nước tháng ${periodLabel(next)}</a></div>` : ''}
      </div>`;
  }
  const rows = missing.map((r) => rowState(r, period));
  const priceText = (pr) => `Điện ${money(pr.electricity)} đ/kWh, nước ${money(pr.water)} đ/m³`;
  // Xem nhiều nhà: chia phòng theo nhà, mỗi nhà ghi kèm đơn giá riêng.
  const groups = showHouse()
    ? groupByHouse(rows, (x) => x.r.id).map((g) => ({ ...g, note: priceText(propSettings(g.prop.id).prices || {}) }))
    : [{ prop: null, items: rows }];
  const single = currentProp() || S().properties[0];
  return `
    <section class="section" style="margin-top:0" aria-labelledby="meter-title">
      <div class="section-head">
        <h2 class="section-title" id="meter-title">Ghi chỉ số điện nước</h2>
        <span class="section-note">${missing.length} phòng chưa có hoá đơn tháng này.${showHouse() ? '' : ` ${priceText(propSettings(single?.id).prices || {})}.`}</span>
      </div>
      ${mobile.matches ? `<div class="mcards">${groups.map((g) => `${g.prop ? houseHead(g.prop, g.note) : ''}${g.items.map(meterCard).join('')}`).join('')}</div>` : `
        <div class="sheet scroll-x meter-table-wrap">
          <table class="table meter-table">
            <thead><tr><th>Phòng</th><th class="num">Số điện: cũ → mới</th><th class="num">Số nước: cũ → mới</th><th class="num">Tạm tính</th></tr></thead>
            <tbody>${groups.map((g) => `${g.prop ? `<tr class="group-row"><td colspan="4"><b>${esc(g.prop.name)}</b>${esc(g.note)}</td></tr>` : ''}${g.items.map(meterRow).join('')}`).join('')}</tbody>
          </table>
        </div>`}
      <div class="sticky-foot">
        <div class="foot-text">
          <div data-out="summary" class="muted"></div>
          <div data-out="foot-sync" class="warn-text foot-sync" hidden></div>
        </div>
        <div class="head-actions">
          <label class="check issue-label"><span class="muted">Ngày lập</span>
            <input type="date" class="input issue-date" data-issue value="${esc(view.issueDate || todayISO())}"></label>
          <button type="button" class="btn primary" data-act="create" disabled>${icon('receipt')}Lập hoá đơn</button>
        </div>
      </div>
    </section>`;
}

function meterInput(s, f, cls, label, id = '') {
  return `<input class="input num ${cls}" ${id ? `id="${id}"` : ''} data-f="${f}" inputmode="decimal" enterkeyhint="next" autocomplete="off" aria-label="${esc(label)}" value="${esc(s.raw[f])}">`;
}

function meterRow(s) {
  const code = roomLabel(s.r);
  return `
    <tr data-room="${s.r.id}">
      <td><b>${esc(s.r.code)}</b><span class="sub">${esc(s.t?.name || '')}</span><span data-out="sync"></span></td>
      <td class="num">
        <div class="meter-group">${meterInput(s, 'elec_old', 'old', `Số điện cũ phòng ${code}`)}<span class="arrow" aria-hidden="true">→</span>${meterInput(s, 'elec_new', 'new', `Số điện mới phòng ${code}`)}</div>
        <span class="usage" data-out="elec"></span><span class="usage warn-text" data-out="elec-hint" hidden></span>
      </td>
      <td class="num">
        <div class="meter-group">${meterInput(s, 'water_old', 'old', `Số nước cũ phòng ${code}`)}<span class="arrow" aria-hidden="true">→</span>${meterInput(s, 'water_new', 'new', `Số nước mới phòng ${code}`)}</div>
        <span class="usage" data-out="water"></span><span class="usage warn-text" data-out="water-hint" hidden></span>
      </td>
      <td class="num"><b data-out="total"></b><span class="sub" data-out="state"></span></td>
    </tr>`;
}

/** Ô số cũ trên điện thoại: chữ bấm vào để sửa; thành ô nhập khi chưa có số hoặc đã sửa. */
function oldReading(s, m, name) {
  const f = `${m}_old`;
  if (s.oldFixed[m]) {
    return `<button type="button" class="mold" data-edit="${f}" aria-label="Số ${name} cũ ${esc(s.raw[f])}, bấm để sửa">cũ ${esc(s.raw[f])}</button>`;
  }
  return `<span class="mold-wrap">cũ ${meterInput(s, f, 'mold-input', `Số ${name} cũ phòng ${roomLabel(s.r)}`)}</span>`;
}

function meterCard(s) {
  const code = roomLabel(s.r);
  const col = ({ m, label }) => {
    const id = `m${s.r.id}-${m}`;
    const name = label.toLowerCase();
    return `
      <div class="field">
        <label for="${id}">${label} mới</label>
        ${meterInput(s, `${m}_new`, 'mnew', `Số ${name} mới phòng ${code}`, id)}
        <div class="mhint">${oldReading(s, m, name)}<span class="muse" data-out="${m}"></span></div>
      </div>`;
  };
  return `
    <div class="mcard" data-room="${s.r.id}">
      <div class="mcard-head">
        <div class="mcard-who"><b>${esc(s.r.code)}</b><span class="muted">${esc(s.t?.name || '')}</span></div>
        <span data-out="sync"></span>
      </div>
      <div class="mcard-grid">${METERS.map(col).join('')}</div>
      <p class="mwarn warn-text" data-out="warn" hidden></p>
      <div class="mcard-total"><span data-out="state" class="muted">Tạm tính</span><span data-out="total"></span></div>
    </div>`;
}

/** Thay chữ "cũ 87" bằng ô nhập để sửa số cũ (VD thay đồng hồ mới). */
function editOld(btn) {
  const host = btn.closest('[data-room]');
  const r = host && room(Number(host.dataset.room));
  if (!r) return;
  const s = rowState(r, view.period);
  const f = btn.dataset.edit;
  const wrap = document.createElement('span');
  wrap.className = 'mold-wrap';
  wrap.innerHTML = `cũ ${meterInput(s, f, 'mold-input', `Số ${f === 'elec_old' ? 'điện' : 'nước'} cũ phòng ${roomLabel(r)}`)}`;
  btn.replaceWith(wrap);
  const input = wrap.querySelector('input');
  input.focus();
  input.select();
}

function updateRow(el, roomId) {
  const host = el.querySelector(`[data-room="${roomId}"]`);
  const r = room(roomId);
  if (!host || !r) return;
  const s = rowState(r, view.period);
  const out = (k) => host.querySelector(`[data-out="${k}"]`);
  const shown = [];
  let typing = false;
  for (const { m, unit } of METERS) {
    const input = host.querySelector(`[data-f=${m}_new]`);
    // Đang gõ dở số mới (chưa đủ chữ số như số cũ): chưa báo "nhỏ hơn số cũ".
    const midway = s.lower[m] && input === document.activeElement
      && digitCount(input.value) < digitCount(s.raw[`${m}_old`]);
    if (midway) typing = true;
    else if (s.problem[m]) shown.push(s.problem[m]);
    input?.classList.toggle('invalid', Boolean(s.problem[m]) && !midway);
    input?.classList.toggle('warn', Boolean(s.warn[m]));
    const u = m === 'elec' ? s.c.eu : s.c.wu;
    const use = out(m);
    if (use) {
      const ok = !s.problem[m] && u !== null && !Number.isNaN(u) && u >= 0;
      use.textContent = !ok ? '' : mobile.matches ? `dùng ${num(u)} ${unit}` : `${num(u)} ${unit} = ${money(s.c[m])} đ`;
      use.classList.toggle('warn-text', Boolean(s.warn[m]));
    }
    const hint = out(`${m}-hint`);
    if (hint) {
      hint.hidden = !s.warn[m];
      hint.textContent = s.warn[m]?.hint || '';
    }
  }
  const warnBox = out('warn');
  if (warnBox) {
    warnBox.hidden = !s.warnings.length;
    warnBox.textContent = s.warnings.length ? `Kiểm tra lại số trên đồng hồ: ${s.warnings.join('; ')}.` : '';
  }
  const total = out('total');
  const state = out('state');
  const sub = mobile.matches ? '' : 'sub ';
  if (!s.entered) {
    total.textContent = '—';
    state.textContent = 'chưa nhập';
    state.className = mobile.matches ? 'faint' : 'sub';
  } else if (shown.length) {
    total.textContent = '—';
    state.textContent = shown.join(', ');
    state.className = `${sub}due-text`;
  } else if (typing) {
    total.textContent = '—';
    state.textContent = 'đang nhập';
    state.className = `${sub}faint`;
  } else {
    total.textContent = vnd(s.c.total);
    if (s.missing.length) {
      state.textContent = `thiếu ${s.missing.join(', ')}`;
      state.className = `${sub}warn-text`;
    } else if (s.warnings.length && !mobile.matches) {
      state.textContent = `kiểm tra lại số ${METERS.filter(({ m }) => s.warn[m]).map(({ label }) => label.toLowerCase()).join(', ')}`;
      state.className = 'sub warn-text';
    } else {
      state.textContent = 'tạm tính';
      state.className = `${sub}faint`;
    }
  }
  paintRowSync(host, view.period, roomId);
}

function updateFoot(el) {
  const missing = roomsMissingInvoice(view.period);
  const rows = missing.map((r) => rowState(r, view.period));
  const ready = rows.filter((s) => s.entered && !s.invalid);
  const total = sum(ready, (s) => s.c.total);
  const warned = ready.filter((s) => s.warnings.length).length;
  const summary = el.querySelector('[data-out=summary]');
  if (summary) {
    summary.innerHTML = ready.length
      ? `Đã nhập <b class="tnum" style="color:var(--ink)">${ready.length}/${missing.length}</b> phòng, tạm tính <b class="tnum" style="color:var(--ink)">${vnd(total)}</b>${warned ? `. <span class="warn-text">${warned} phòng cần kiểm tra lại số</span>` : ''}`
      : `Nhập chỉ số mới cho ${missing.length} phòng.${mobile.matches ? '' : ' Bấm Enter để sang ô tiếp theo.'}`;
  }
  const btn = el.querySelector('[data-act=create]');
  if (btn) {
    btn.disabled = !ready.length;
    btn.innerHTML = `${icon('receipt')}${ready.length ? `Lập ${ready.length} hoá đơn` : 'Lập hoá đơn'}`;
  }
  paintFootSync(el);
}

async function createInvoices(el, btn) {
  const period = view.period;
  const rows = roomsMissingInvoice(period).map((r) => rowState(r, period)).filter((s) => s.entered);
  if (!rows.length) return;
  const bad = rows.filter((s) => s.invalid);
  if (bad.length) {
    toast(`Kiểm tra lại: ${bad.map((s) => `${roomLabel(s.r)} (${s.problems.join(', ')})`).join('; ')}`, 'error');
    return;
  }
  const warned = rows.filter((s) => s.warnings.length);
  const incomplete = rows.filter((s) => s.missing.length);
  if (warned.length || incomplete.length) {
    const parts = [];
    if (warned.length) {
      parts.push(`Số khác hẳn mọi tháng, có thể gõ nhầm:<br>${warned.map((s) => `<b>${esc(roomLabel(s.r))}</b>: ${esc(s.warnings.join('; '))}`).join('<br>')}`);
    }
    if (incomplete.length) {
      parts.push(`Chưa nhập đủ, khoản thiếu chỉ số sẽ tính 0 đ:<br>${incomplete.map((s) => `<b>${esc(roomLabel(s.r))}</b>: thiếu ${esc(s.missing.join(', '))}`).join('<br>')}`);
    }
    const ok = await confirmBox({
      title: 'Kiểm tra lại trước khi lập hoá đơn',
      message: `${parts.join('<br><br>')}<br><br>Vẫn lập ${rows.length} hoá đơn?`,
      ok: 'Vẫn lập',
    });
    if (!ok) return;
  }
  const issueDate = el.querySelector('[data-issue]')?.value || todayISO();
  const items = rows.map((s) => ({
    room_id: s.r.id,
    tenant_id: s.t?.id ?? null,
    period,
    issue_date: issueDate,
    elec_old: s.v.elec_old, elec_new: s.v.elec_new, elec_price: s.v.elec_price,
    water_old: s.v.water_old, water_new: s.v.water_new, water_price: s.v.water_price,
    rent: s.v.rent, rent_note: '', fees: s.v.fees, adjust: 0, adjust_note: '', note: '',
  }));
  btn.disabled = true;
  try {
    const res = await api.post('/api/invoices', { items });
    for (const s of rows) {
      const k = dkey(period, s.r.id);
      clearTimeout(timers.get(k));
      timers.delete(k);
      delete pending[k];
      failed.delete(k);
      keepReading(period, s.r.id, null);
    }
    savePending();
    view.filter = 'all';
    await refresh();
    toast(`Đã lập ${res.ids.length} hoá đơn tháng ${periodLabel(period)}. Bấm vào từng hoá đơn để in hoặc gửi cho khách.`);
  } catch (err) {
    btn.disabled = false;
    if (err.status === 409 && err.data?.code === 'duplicate') {
      // Có phòng vừa được lập hoá đơn trên máy khác: tải lại cho đúng, không lập trùng.
      try { await refresh(); } catch { /* vẫn báo bên dưới */ }
      toast(`${err.message} Có thể hoá đơn vừa được lập trên máy khác nên chưa lập thêm hoá đơn nào. Danh sách đã được cập nhật, hãy kiểm tra rồi bấm lập lại.`, 'error');
    } else {
      showError(err);
    }
  }
}

// ---------------------------------------------------------------------------
// Danh sách hoá đơn của tháng
// ---------------------------------------------------------------------------
function filterInvoices(invs) {
  if (view.filter === 'unpaid') return invs.filter((i) => i.status !== 'paid');
  if (view.filter === 'paid') return invs.filter((i) => i.status === 'paid');
  return invs;
}

function invoiceSection(period, invs) {
  const head = (note = '') => `
    <div class="section-head"><h2 class="section-title" id="list-title">Hoá đơn tháng ${periodLabel(period)}</h2>${note}</div>`;
  if (!invs.length) {
    return `
      <section class="section" aria-labelledby="list-title">
        ${head()}
        <div class="sheet">${emptyState('Chưa có hoá đơn nào', 'Ghi chỉ số điện nước ở trên, hoặc bấm "Lập hoá đơn lẻ".')}</div>
      </section>`;
  }
  const total = sum(invs, (i) => i.total);
  const paid = sum(invs, (i) => i.paid);
  const remaining = sum(invs, (i) => Math.max(i.remaining, 0));
  const unpaidN = invs.filter((i) => i.status !== 'paid').length;
  const list = filterInvoices(invs);
  return `
    <section class="section" aria-labelledby="list-title">
      ${head(`<span class="section-note">Tổng ${vnd(total)}, đã thu ${vnd(paid)}, còn lại <b class="${remaining ? 'due-text' : ''}">${vnd(remaining)}</b></span>`)}
      <div class="toolbar">
        ${seg('filter', [
          { value: 'all', label: 'Tất cả', n: invs.length },
          { value: 'unpaid', label: 'Chưa thu', n: unpaidN },
          { value: 'paid', label: 'Đã thu', n: invs.length - unpaidN },
        ], view.filter)}
        <span class="spacer"></span>
        ${list.length ? `<button type="button" class="btn" data-act="print">${icon('print')}In ${list.length} hoá đơn</button>` : ''}
      </div>
      <div class="sheet scroll-x">
        ${list.length ? `
          <table class="table responsive">
            <thead><tr><th>Phòng</th><th>Người thuê</th><th class="num col-md-hide">Điện</th><th class="num col-md-hide">Nước</th><th class="num">Tổng tiền</th><th class="num">Đã thu</th><th class="num">Còn lại</th><th>Trạng thái</th><th class="act"><span class="sr-only">Thao tác</span></th></tr></thead>
            <tbody>${list.map((i) => `
              <tr data-inv="${i.id}" tabindex="0">
                <td class="strong">${roomCell(i.room_id)}</td>
                <td data-label="Người thuê">${esc(i.tenant_name || '—')}</td>
                <td class="num col-md-hide" data-label="Điện">${usage(i, 'elec')}</td>
                <td class="num col-md-hide" data-label="Nước">${usage(i, 'water')}</td>
                <td class="num" data-label="Tổng tiền">${money(i.total)}</td>
                <td class="num" data-label="Đã thu">${money(i.paid)}</td>
                <td class="num" data-label="Còn lại">${i.remaining > 0 ? `<span class="due-text">${money(i.remaining)}</span>` : ''}${i.prev_debt > 0 ? `<span class="sub due-text">+ nợ cũ ${money(i.prev_debt)}</span>` : ''}</td>
                <td>${statusChip(i)}</td>
                <td class="act">${i.due > 0 ? `<button type="button" class="btn sm pay" data-pay="${i.id}">${icon('cash')}Thu tiền</button>` : ''}</td>
              </tr>`).join('')}</tbody>
          </table>` : emptyState(view.filter === 'unpaid' ? 'Đã thu đủ tất cả hoá đơn tháng này' : 'Chưa có hoá đơn nào đã thu đủ')}
      </div>
    </section>`;
}
