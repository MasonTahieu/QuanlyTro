// Thu chi của một tháng hoặc một năm, mở từ trang Báo cáo (#/bao-cao/2026-01, #/bao-cao/2026):
// tổng thu, tổng chi, chia theo nhà khi xem tất cả các nhà, và từng khoản.
// Tiền phòng đã thu lấy từ các lần thu tiền hoá đơn; các khoản thu chi khác do người dùng ghi.
import { emptyState, houseTag, pageHead, roomCell } from '../common.js';
import { openTxForm } from '../forms.js';
import { S, hasPeople, personName, property, roomLabel, roomProp, setScope, showHouse, tenant } from '../store.js';
import { bindPeriodPicker, bindYearPicker, icon, periodPicker, seg, yearPicker } from '../ui.js';
import { daysInMonth, esc, fmtDate, matches, money, periodLabel, sum, todayISO, vnd } from '../util.js';

/** Đường dẫn hợp lệ: tháng "2026-01" hoặc năm "2026". */
export const isScope = (s) => /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(s || '');
const isMonth = (s) => s.length === 7;
/** "tháng 01/2026" hoặc "năm 2026". */
export const scopeLabel = (s) => (isMonth(s) ? `tháng ${periodLabel(s)}` : `năm ${s}`);

const filters = { type: 'all', category: '', q: '' };
const filtered = () => filters.type !== 'all' || Boolean(filters.category) || Boolean(filters.q);
/** Bỏ bộ lọc khi về trang báo cáo năm, để lần mở một tháng sau đó thấy đủ các khoản. */
export function resetFilters() {
  Object.assign(filters, { type: 'all', category: '', q: '' });
}

/** Ngày mặc định cho khoản mới: hôm nay nếu nằm trong tháng / năm đang xem, ngược lại ngày gần hôm nay nhất trong đó. */
function defaultDate(s) {
  const today = todayISO();
  const first = isMonth(s) ? `${s}-01` : `${s}-01-01`;
  const last = isMonth(s) ? `${s}-${String(daysInMonth(s)).padStart(2, '0')}` : `${s}-12-31`;
  if (today < first) return first;
  return today > last ? last : today;
}

/** Mở form ghi khoản thu / chi, ngày mặc định nằm trong tháng / năm `s` đang xem. */
export function addTx(type, s) {
  openTxForm({ type, date: defaultDate(s) });
}

/** Gộp thanh toán tiền phòng và các khoản thu chi thành một danh sách. */
function entries() {
  const d = S();
  const out = [];
  for (const p of d.payments) {
    const inv = p.invoice_id ? d.invoiceById.get(p.invoice_id) : null;
    const code = roomLabel(p.room_id);
    const t = p.tenant_id ? tenant(p.tenant_id) : null;
    // Một lần thu có thể trả cho nhiều kỳ (trừ vào kỳ cũ nhất trước).
    const periods = [...new Set((p.allocs || []).map(([iid]) => d.invoiceById.get(iid)?.period).filter(Boolean))].sort();
    if (!periods.length && inv) periods.push(inv.period);
    out.push({
      kind: 'payment', id: p.id, date: p.date, type: 'thu', category: 'Tiền phòng',
      roomCode: `${code} ${roomProp(p.room_id)?.name || ''}`, place: roomCell(p.room_id),
      content: periods.length ? `Tiền phòng ${code} tháng ${periods.map(periodLabel).join(', ')}` : `Thu tiền phòng ${code}`,
      sub: [t?.name, p.method, p.note, p.unapplied > 0 ? `còn dư ${vnd(p.unapplied)}` : '',
        hasPeople() && p.created_by != null ? `${personName(p.created_by)} thu` : ''].filter(Boolean).join(', '),
      amount: p.amount, invoiceId: inv?.id || null,
    });
  }
  for (const x of d.transactions) {
    const house = property(x.property_id);
    let place = x.room_id ? roomCell(x.room_id) : '';
    if (!x.room_id && showHouse()) place = house ? houseTag(house) : '<span class="faint">Chung</span>';
    out.push({
      kind: 'tx', id: x.id, date: x.date, type: x.type, category: x.category,
      roomCode: `${x.room_id ? roomLabel(x.room_id) : ''} ${house ? `${house.code} ${house.name}` : 'chung'}`, place,
      content: x.content, amount: x.amount,
      sub: [x.note, hasPeople() && x.created_by != null ? `${personName(x.created_by)} ghi` : ''].filter(Boolean).join(', '),
    });
  }
  return out;
}

/**
 * Thu chi từng nhà trong tháng / năm `prefix` (tiền thu theo ngày nhận, hoá đơn theo tháng của hoá đơn).
 * Gồm các nhà đang dùng, và cả nhà đã ngừng dùng nếu có số liệu trong kỳ, để cộng lại khớp với tổng.
 */
export function houseTotals(prefix) {
  const d = S();
  const rows = d.properties.map((p) => {
    const rooms = d.all.rooms.filter((r) => r.property_id === p.id);
    const ids = new Set(rooms.map((r) => r.id));
    const thuPhong = sum(d.all.payments.filter((x) => ids.has(x.room_id) && x.date.startsWith(prefix)), (x) => x.amount);
    const txs = d.all.transactions.filter((x) => x.property_id === p.id && x.date.startsWith(prefix));
    const thuKhac = sum(txs.filter((x) => x.type === 'thu'), (x) => x.amount);
    const chi = sum(txs.filter((x) => x.type === 'chi'), (x) => x.amount);
    const invs = d.all.invoices.filter((i) => ids.has(i.room_id) && i.period.startsWith(prefix));
    return {
      p, rooms: rooms.length, occupied: rooms.filter((r) => r.status === 'occupied').length,
      thuPhong, thuKhac, thu: thuPhong + thuKhac, chi, net: thuPhong + thuKhac - chi,
      billed: sum(invs, (i) => i.total), remaining: sum(invs, (i) => Math.max(i.remaining, 0)),
    };
  }).filter((x) => x.p.active || x.thu || x.chi || x.billed);
  const sharedTx = d.all.transactions.filter((x) => !x.property_id && x.date.startsWith(prefix));
  const shared = {
    thu: sum(sharedTx.filter((x) => x.type === 'thu'), (x) => x.amount),
    chi: sum(sharedTx.filter((x) => x.type === 'chi'), (x) => x.amount),
  };
  return { rows, shared };
}

/** Tên nhà trong bảng: bấm để chỉ xem nhà đó. */
export function houseButton(p) {
  return `<button type="button" class="link-btn room-code" data-house="${p.id}">${houseTag(p)}${esc(p.name)}</button>${p.active ? '' : '<span class="sub">Đã ngừng dùng</span>'}`;
}

const signed = (n) => `<span class="${n < 0 ? 'due-text' : ''}">${money(n)}</span>`;

function housesSection(s) {
  const { rows, shared } = houseTotals(s);
  const T = ['thuPhong', 'thuKhac', 'chi', 'net'].reduce((o, k) => ({ ...o, [k]: sum(rows, (r) => r[k]) }), {});
  T.thuKhac += shared.thu;
  T.chi += shared.chi;
  T.net += shared.thu - shared.chi;
  return `
    <section class="section" aria-labelledby="houses-title">
      <div class="section-head">
        <h2 class="section-title" id="houses-title">Từng nhà</h2>
        <span class="section-note">Bấm tên nhà để xem riêng nhà đó.</span>
      </div>
      <div class="sheet scroll-x">
        <table class="table">
          <caption class="sr-only">Thu chi từng nhà ${esc(scopeLabel(s))}</caption>
          <thead><tr><th>Nhà</th><th class="num">Tiền phòng đã thu</th><th class="num">Thu khác</th><th class="num">Chi</th><th class="num">Còn lại</th></tr></thead>
          <tbody>${rows.map((x) => `
            <tr>
              <td class="strong">${houseButton(x.p)}</td>
              <td class="num">${money(x.thuPhong)}</td>
              <td class="num">${money(x.thuKhac)}</td>
              <td class="num">${money(x.chi)}</td>
              <td class="num strong">${signed(x.net)}</td>
            </tr>`).join('')}
            ${shared.thu || shared.chi ? `
            <tr>
              <td class="strong">Khoản chung các nhà</td>
              <td class="num"></td>
              <td class="num">${money(shared.thu)}</td>
              <td class="num">${money(shared.chi)}</td>
              <td class="num strong">${signed(shared.thu - shared.chi)}</td>
            </tr>` : ''}</tbody>
          <tfoot><tr><td>Tất cả</td><td class="num">${money(T.thuPhong)}</td><td class="num">${money(T.thuKhac)}</td>
            <td class="num">${money(T.chi)}</td><td class="num">${signed(T.net)}</td></tr></tfoot>
        </table>
      </div>
    </section>`;
}

/** Vẽ trang thu chi của tháng / năm `s`. */
export function renderPeriod(el, s) {
  const y = s.slice(0, 4);
  const inScope = entries().filter((x) => x.date.startsWith(s));
  const cats = [...new Set(inScope.map((x) => x.category))].sort((a, b) => a.localeCompare(b, 'vi'));
  if (filters.category && !cats.includes(filters.category)) filters.category = '';
  const thuPhong = sum(inScope.filter((x) => x.kind === 'payment'), (x) => x.amount);
  const thuKhac = sum(inScope.filter((x) => x.kind === 'tx' && x.type === 'thu'), (x) => x.amount);
  const chi = sum(inScope.filter((x) => x.type === 'chi'), (x) => x.amount);
  const net = thuPhong + thuKhac - chi;
  const count = (type) => inScope.filter((x) => x.type === type).length;

  el.innerHTML = `
    ${pageHead({
      back: { href: '#/bao-cao', label: `Báo cáo năm ${y}` },
      title: `Thu chi ${scopeLabel(s)}`,
      sub: 'Tiền phòng tự vào đây mỗi lần thu tiền hoá đơn. Các khoản khác bấm Khoản thu hoặc Khoản chi để ghi.',
      actions: `
        ${isMonth(s) ? periodPicker(s) : yearPicker(Number(y))}
        <button type="button" class="btn" data-act="add-thu">${icon('plus')}Khoản thu</button>
        <button type="button" class="btn primary" data-act="add-chi">${icon('plus')}Khoản chi</button>`,
    })}
    <div class="stats">
      <div class="stat"><div class="stat-label">Tổng thu</div><div class="stat-value">${vnd(thuPhong + thuKhac)}</div>
        <div class="stat-sub">Tiền phòng ${vnd(thuPhong)}, thu khác ${vnd(thuKhac)}</div></div>
      <div class="stat"><div class="stat-label">Tổng chi</div><div class="stat-value">${vnd(chi)}</div></div>
      <div class="stat"><div class="stat-label">Còn lại</div><div class="stat-value ${net < 0 ? 'due-text' : ''}">${net < 0 ? '−' : ''}${vnd(Math.abs(net))}</div>
        <div class="stat-sub">Tổng thu trừ tổng chi</div></div>
    </div>

    ${showHouse() && inScope.length ? housesSection(s) : ''}

    <section class="section" aria-labelledby="entries-title">
      <div class="section-head">
        <h2 class="section-title" id="entries-title">Từng khoản</h2>
        <span class="section-note">Bấm vào một khoản để xem hoặc sửa.</span>
      </div>
      <div class="toolbar">
        ${seg('type', [
          { value: 'all', label: 'Tất cả', n: inScope.length },
          { value: 'thu', label: 'Thu', n: count('thu') },
          { value: 'chi', label: 'Chi', n: count('chi') },
        ], filters.type)}
        <select class="input" data-cat aria-label="Lọc theo hạng mục" style="width:auto;height:38px">
          <option value="">Mọi hạng mục</option>
          ${cats.map((c) => `<option ${c === filters.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
        </select>
        <span class="spacer"></span>
        <label class="search">${icon('search')}<span class="sr-only">Tìm trong các khoản thu chi</span>
          <input class="input" type="search" data-q value="${esc(filters.q)}" placeholder="Tìm nội dung, phòng"></label>
      </div>
      <div class="sheet" data-list></div>
    </section>`;

  if (isMonth(s)) bindPeriodPicker(el, (p) => { location.hash = `#/bao-cao/${p}`; });
  else bindYearPicker(el, (yy) => { location.hash = `#/bao-cao/${yy}`; });
  el.querySelector('[data-cat]').addEventListener('change', (e) => { filters.category = e.target.value; drawList(el, s, inScope); });
  el.querySelector('[data-q]').addEventListener('input', (e) => { filters.q = e.target.value; drawList(el, s, inScope); });

  const openTx = (row) => openTxForm({ tx: S().all.transactions.find((x) => x.id === Number(row.dataset.tx)) });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) {
      if (b.dataset.act === 'add-thu') addTx('thu', s);
      else if (b.dataset.act === 'add-chi') addTx('chi', s);
      else if (b.dataset.house) setScope(Number(b.dataset.house));
      else if (b.dataset.value && b.closest('[data-seg=type]')) {
        filters.type = b.dataset.value;
        b.closest('[data-seg]').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        drawList(el, s, inScope);
      }
      return;
    }
    const row = e.target.closest('tr[data-tx]');
    if (row) openTx(row);
  });
  el.addEventListener('keydown', (e) => {
    const row = e.target.closest?.('tr[data-tx]');
    if (row && row === e.target && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTx(row); }
  });
  drawList(el, s, inScope);
}

function drawList(el, s, inScope) {
  let list = inScope;
  if (filters.type !== 'all') list = list.filter((x) => x.type === filters.type);
  if (filters.category) list = list.filter((x) => x.category === filters.category);
  if (filters.q) list = list.filter((x) => matches(`${x.content} ${x.sub} ${x.roomCode} ${x.category}`, filters.q));
  list = [...list].sort((a, b) => b.date.localeCompare(a.date) || (a.kind === b.kind ? b.id - a.id : a.kind === 'tx' ? -1 : 1));
  const thu = sum(list.filter((x) => x.type === 'thu'), (x) => x.amount);
  const chi = sum(list.filter((x) => x.type === 'chi'), (x) => x.amount);
  const place = showHouse() ? 'Nhà, phòng' : 'Phòng';

  el.querySelector('[data-list]').innerHTML = list.length ? `
    <table class="table responsive">
      <thead><tr><th>Ngày</th><th>Nội dung</th><th>Hạng mục</th><th>${place}</th><th class="num">Thu</th><th class="num">Chi</th></tr></thead>
      <tbody>${list.map((x) => `
        <tr ${x.kind === 'payment' ? (x.invoiceId ? `data-inv="${x.invoiceId}" tabindex="0"` : '') : `data-tx="${x.id}" tabindex="0"`}>
          <td class="nowrap strong">${fmtDate(x.date)}</td>
          <td>${esc(x.content)}${x.sub ? `<span class="sub">${esc(x.sub)}</span>` : ''}</td>
          <td data-label="Hạng mục">${esc(x.category)}</td>
          <td data-label="${place}">${x.place}</td>
          <td class="num" data-label="Thu">${x.type === 'thu' ? money(x.amount) : ''}</td>
          <td class="num" data-label="Chi">${x.type === 'chi' ? money(x.amount) : ''}</td>
        </tr>`).join('')}</tbody>
      <tfoot><tr>
        <td colspan="4">Cộng ${list.length} khoản${filtered() ? ' đang lọc' : ''}</td>
        <td class="num" data-label="Thu">${filters.type === 'chi' ? '' : money(thu)}</td>
        <td class="num" data-label="Chi">${filters.type === 'thu' ? '' : money(chi)}</td>
      </tr></tfoot>
    </table>` : emptyState(
    `Không có khoản nào ${scopeLabel(s)}`,
    filtered() ? 'Thử bỏ bớt bộ lọc.' : 'Bấm "Khoản thu" hoặc "Khoản chi" để ghi.',
  );
}
