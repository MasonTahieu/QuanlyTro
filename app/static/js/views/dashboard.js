// Tổng quan: tiền còn phải thu, bảng các phòng, việc cần chú ý.
import { api } from '../api.js';
import {
  byHouse, emptyState, houseTag, invoicesOf, lastPaymentDate, latestPeriod, nextPeriodToBill, oldestUnpaidPeriod,
  pageHead, readingsProgress, roomPeriodInvoice, roomsMissingInvoice, roomsOwing,
} from '../common.js';
import { backupDue, downloadBackup, fmtBackup } from '../download.js';
import { openHandoverForm, openRoomForm, openTxForm } from '../forms.js';
import {
  S, activeProps, contractState, currentProp, houseName, isOwner, multi, personName, property, refresh, roomDebt, roomLabel,
  roomTenants, setScope, showHouse,
} from '../store.js';
import { confirmBox, icon, modal, showError, toast } from '../ui.js';
import { currentPeriod, esc, fmtDate, longDate, money, periodLabel, sum, vnd } from '../util.js';

export const title = 'Tổng quan';

export function render(el) {
  const d = S();
  const period = latestPeriod();
  const next = nextPeriodToBill();
  const prog = readingsProgress(next);
  const cur = currentPeriod();

  const owing = roomsOwing();
  const totalDue = sum(owing, (r) => roomDebt(r.id));
  const invs = period ? invoicesOf(period) : [];
  const billed = sum(invs, (i) => i.total);
  const collected = sum(invs, (i) => i.paid);
  const pct = billed > 0 ? Math.min(100, Math.round((collected / billed) * 100)) : 0;

  const thuPhong = sum(d.payments.filter((p) => p.date.startsWith(cur)), (p) => p.amount);
  const thuKhac = sum(d.transactions.filter((x) => x.type === 'thu' && x.date.startsWith(cur)), (x) => x.amount);
  const chi = sum(d.transactions.filter((x) => x.type === 'chi' && x.date.startsWith(cur)), (x) => x.amount);

  const alerts = buildAlerts(period);

  el.innerHTML = `
    ${pageHead({ title: 'Tổng quan', sub: esc(longDate(d.meta.today || undefined)) })}
    ${upgradeBanner(d.meta.upgrade_notice)}
    ${importBanner(d.meta.import_report)}
    <div class="hero">
      <section class="hero-card" aria-labelledby="due-label">
        <div class="hero-label" id="due-label">Còn phải thu</div>
        <div class="hero-figure num">${money(totalDue)}<span class="unit">đ</span></div>
        <p class="hero-line">${owingText(owing)}</p>
        ${period ? `
          <div class="meter" role="img" aria-label="Đã thu ${pct}% tiền tháng ${periodLabel(period)}"><span style="width:${pct}%"></span></div>
          <p class="hero-line">Tiền tháng ${periodLabel(period)}: đã thu ${vnd(collected)} trên ${vnd(billed)}</p>` : ''}
        ${prog.done ? `<p class="hero-line">Tháng ${periodLabel(next)}: đã ghi điện nước ${prog.done}/${prog.total} phòng, chưa lập hoá đơn.</p>` : ''}
        <div class="hero-actions">
          ${owing.length && period ? `<a class="btn stamp-btn" href="#/hoa-don/${period}?loc=chua-thu">${icon('cash')}Thu tiền</a>` : ''}
          <a class="btn ${owing.length ? '' : 'primary'}" href="#/hoa-don/${next}">${icon('bolt')}Ghi điện nước tháng ${periodLabel(next)}</a>
        </div>
      </section>
      <section class="hero-card month-card" aria-labelledby="cash-title">
        <h3 id="cash-title">Thu chi tháng ${periodLabel(cur)}</h3>
        <dl class="kv">
          <dt>Tiền phòng đã thu</dt><dd>${vnd(thuPhong)}</dd>
          <dt>Thu khác</dt><dd>${vnd(thuKhac)}</dd>
          <dt>Chi</dt><dd>${chi ? `−${vnd(chi)}` : vnd(0)}</dd>
          <dt class="kv-total">Còn lại</dt><dd class="kv-total">${vnd(thuPhong + thuKhac - chi)}</dd>
        </dl>
        <div class="hero-actions">
          <button type="button" class="btn sm" data-act="add-chi">${icon('plus')}Ghi khoản chi</button>
          <a class="btn sm ghost" href="#/bao-cao/${cur}">Xem từng khoản</a>
        </div>
      </section>
    </div>

    ${isOwner() ? managersCashSection() : myCashSection()}

    ${showHouse() ? housesSection(period, cur) : ''}

    <section class="section" aria-labelledby="rooms-title">
      <div class="section-head">
        <h2 class="section-title" id="rooms-title">Các phòng${period ? ` <span class="faint" style="font-weight:400">tháng ${periodLabel(period)}</span>` : ''}</h2>
        <span class="section-note">${roomsNote(d.rooms)}</span>
      </div>
      ${d.rooms.length
        ? byHouse(d.rooms, (r) => r.id, (list) => `<div class="tiles">${list.map((r) => tile(r, period)).join('')}</div>`, (p, list) => roomsNote(list))
        : `<div class="sheet">${emptyState(
          currentProp() && multi() ? `${houseName(currentProp(), { cap: true })} chưa có phòng nào` : 'Chưa có phòng nào',
          isOwner() ? 'Thêm phòng đầu tiên, hoặc nhập dữ liệu từ file Excel trong Cài đặt.' : 'Chủ nhà chưa thêm phòng cho nhà này.',
          isOwner() ? `<button type="button" class="btn primary" data-act="add-room">${icon('plus')}Thêm phòng</button>` : '',
        )}</div>`}
    </section>

    <section class="section" aria-labelledby="alerts-title">
      <div class="section-head"><h2 class="section-title" id="alerts-title">Cần chú ý</h2></div>
      <div class="sheet">
        ${alerts.length ? `<ul class="alerts">${alerts.map((a) => `
          <li>
            <span class="${a.cls || 'faint'}">${icon(a.icon)}</span>
            <div class="a-body"><div class="a-title">${a.title}</div>${a.sub ? `<div class="a-sub">${a.sub}</div>` : ''}</div>
            <div class="a-act">${a.action || ''}</div>
          </li>`).join('')}</ul>` : '<p class="empty">Không có việc gì cần chú ý.</p>'}
      </div>
    </section>`;

  el.querySelector('[data-act=add-chi]').addEventListener('click', () => openTxForm({ type: 'chi' }));
  el.querySelector('[data-cash]')?.addEventListener('click', onCashClick);
  el.querySelector('[data-act=add-room]')?.addEventListener('click', () => openRoomForm());
  el.querySelector('[data-act=backup]')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      await downloadBackup();
      await refresh();
      toast('Đã tải bản sao lưu. Hãy cất file này ở nơi an toàn (VD Google Drive).');
    } catch (err) { showError(err); } finally { b.disabled = false; }
  });
  el.querySelector('[data-act=import-details]')?.addEventListener('click', () => showImportReport(d.meta.import_report));
  el.querySelectorAll('[data-dismiss]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api.post('/api/dismiss-notice', { key: b.dataset.dismiss });
      await refresh();
    } catch (err) { showError(err); }
  }));
  el.querySelector('[data-houses]')?.addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-house]');
    if (row && !e.target.closest('a, button')) setScope(Number(row.dataset.house));
  });
  el.querySelector('[data-houses]')?.addEventListener('keydown', (e) => {
    const row = e.target.closest?.('tr[data-house]');
    if (row && row === e.target && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setScope(Number(row.dataset.house)); }
  });
}

// ---------------------------------------------------------------------------
// Tiền mặt người quản lý đang giữ
// ---------------------------------------------------------------------------
const NO_CASH = { collected: 0, other: 0, spent: 0, handed: 0, pending: 0, holding: 0 };
const cashOf = (userId) => (S().cash || []).find((c) => c.user_id === userId) || NO_CASH;
const signed = (n) => `${n < 0 ? '−' : ''}${money(Math.abs(n))}`;

/** Người quản lý: số tiền mặt mình đang giữ và các lần nộp cho chủ. */
function myCashSection() {
  const d = S();
  const c = (d.cash || [])[0] || NO_CASH;
  const recent = (d.handovers || []).slice(0, 4);
  const parts = [`thu tiền mặt của khách ${vnd(c.collected)}`];
  if (c.other) parts.push(`thu khác ${vnd(c.other)}`);
  parts.push(`đã chi ${vnd(c.spent)}`, `đã nộp chủ nhà ${vnd(c.handed)}`);
  return `
    <section class="section" aria-labelledby="hold-title" data-cash>
      <div class="section-head"><h2 class="section-title" id="hold-title">Tiền mặt bạn đang giữ</h2></div>
      <div class="sheet hold">
        <div class="hold-main">
          <div class="hold-figure num${c.holding < 0 ? ' due-text' : ''}">${signed(c.holding)}<span class="unit">đ</span></div>
          <p class="hold-line">Từ trước đến nay bạn ${parts.join(', ')}.</p>
          ${c.pending ? `<p class="hold-line warn-text">Trong đó ${vnd(c.pending)} bạn đã báo nộp, đang chờ chủ nhà xác nhận.</p>` : ''}
          <div class="hero-actions"><button type="button" class="btn primary" data-act="handover">${icon('hand')}Nộp tiền cho chủ</button></div>
        </div>
        ${recent.length ? `
          <div class="hold-side">
            <h3 class="hold-title">Các lần nộp gần đây</h3>
            <ul class="hold-list">${recent.map((h) => `
              <li>
                <span class="hold-amt num">${vnd(h.amount)}</span>
                <span class="faint">${fmtDate(h.date)}</span>
                ${h.status === 'pending'
    ? `<span class="chip warn">Chờ xác nhận</span><button type="button" class="btn sm ghost" data-cancel-handover="${h.id}">Huỷ</button>`
    : '<span class="chip paid">Chủ đã nhận</span>'}
              </li>`).join('')}</ul>
          </div>` : ''}
      </div>
    </section>`;
}

/** Chủ nhà: mỗi người quản lý đang giữ bao nhiêu tiền mặt, các lần báo nộp chờ xác nhận. */
function managersCashSection() {
  const d = S();
  const p = multi() ? currentProp() : null;
  // Chỉ hiện người đã có thu, chi hoặc nộp tiền (người chưa làm gì thì chưa có gì để theo dõi).
  const busy = (c) => c.collected || c.other || c.spent || c.handed || c.pending;
  const shown = (d.users || []).filter((u) => (!p || u.property_ids.includes(p.id)) && busy(cashOf(u.id)));
  if (!shown.length) return '';
  const ids = new Set(shown.map((u) => u.id));
  const pending = (d.handovers || []).filter((h) => h.status === 'pending' && ids.has(h.user_id));
  return `
    <section class="section" aria-labelledby="mgr-cash-title" data-cash>
      <div class="section-head">
        <h2 class="section-title" id="mgr-cash-title">Tiền người quản lý đang giữ</h2>
        <span class="section-note">Tiền mặt họ thu, trừ khoản chi họ ghi và tiền đã nộp cho bạn</span>
      </div>
      ${pending.length ? `
        <div class="sheet hold-pending"><ul class="alerts">${pending.map((h) => `
          <li>
            <span class="warn-text">${icon('hand')}</span>
            <div class="a-body"><div class="a-title">${esc(personName(h.user_id))} báo đã nộp ${vnd(h.amount)}</div>
              <div class="a-sub">Ngày ${fmtDate(h.date)}${h.note ? `: ${esc(h.note)}` : ''}</div></div>
            <div class="a-act">
              <button type="button" class="btn sm primary" data-confirm-handover="${h.id}">${icon('check')}Đã nhận</button>
              <button type="button" class="btn sm ghost" data-reject-handover="${h.id}">Chưa nhận</button>
            </div>
          </li>`).join('')}</ul></div>` : ''}
      <div class="sheet">
        <table class="table responsive">
          <thead><tr><th>Người quản lý</th><th class="num">Thu tiền mặt</th><th class="num">Đã chi</th><th class="num">Đã nộp</th><th class="num">Đang giữ</th><th class="act"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>${shown.map((u) => {
    const c = cashOf(u.id);
    return `
            <tr>
              <td class="strong">${esc(u.name)}${u.active ? '' : ' <span class="chip muted">Đã khoá</span>'}${c.pending ? `<span class="sub warn-text">Chờ bạn xác nhận ${vnd(c.pending)}</span>` : ''}</td>
              <td class="num" data-label="Thu tiền mặt">${money(c.collected + c.other)}</td>
              <td class="num" data-label="Đã chi">${money(c.spent)}</td>
              <td class="num" data-label="Đã nộp">${money(c.handed)}</td>
              <td class="num strong${c.holding < 0 ? ' due-text' : ''}" data-label="Đang giữ">${signed(c.holding)}</td>
              <td class="act"><button type="button" class="btn sm" data-receive="${u.id}">${icon('hand')}Ghi đã nhận</button></td>
            </tr>`;
  }).join('')}</tbody>
        </table>
      </div>
    </section>`;
}

async function onCashClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const d = S();
  const find = (id) => (d.handovers || []).find((h) => h.id === Number(id));
  try {
    if (b.dataset.act === 'handover') {
      const c = (d.cash || [])[0] || NO_CASH;
      openHandoverForm({ suggested: c.holding - c.pending });
    } else if (b.dataset.receive) {
      const c = cashOf(Number(b.dataset.receive));
      openHandoverForm({ userId: Number(b.dataset.receive), suggested: c.holding - c.pending });
    } else if (b.dataset.confirmHandover) {
      const h = find(b.dataset.confirmHandover);
      b.disabled = true;
      await api.post(`/api/handovers/${h.id}/confirm`);
      await refresh();
      toast(`Đã xác nhận bạn nhận ${vnd(h.amount)} từ ${personName(h.user_id)}.`);
    } else if (b.dataset.rejectHandover || b.dataset.cancelHandover) {
      const h = find(b.dataset.rejectHandover || b.dataset.cancelHandover);
      const owner = Boolean(b.dataset.rejectHandover);
      const ok = await confirmBox(owner ? {
        title: 'Bạn chưa nhận số tiền này?',
        message: `Báo nộp ${esc(vnd(h.amount))} ngày ${fmtDate(h.date)} của ${esc(personName(h.user_id))} sẽ bị xoá. Số tiền vẫn tính là người này đang giữ.`,
        ok: 'Xoá báo nộp', danger: true,
      } : {
        title: 'Huỷ lần nộp này?',
        message: `Lần báo nộp ${esc(vnd(h.amount))} ngày ${fmtDate(h.date)} sẽ bị huỷ.`,
        ok: 'Huỷ lần nộp', cancel: 'Giữ lại', danger: true,
      });
      if (!ok) return;
      await api.del(`/api/handovers/${h.id}`);
      await refresh();
      toast(owner ? 'Đã xoá báo nộp tiền.' : 'Đã huỷ lần nộp tiền.');
    }
  } catch (err) {
    b.disabled = false;
    showError(err);
  }
}

/** Câu tóm tắt các phòng còn nợ: liệt kê mã phòng, gọn lại khi danh sách dài. */
function owingText(owing) {
  if (!owing.length) return 'Các phòng đang thuê đều đã thanh toán đủ.';
  if (showHouse()) {
    const houses = new Set(owing.map((r) => r.property_id)).size;
    return `${owing.length} phòng chưa thanh toán hết${houses > 1 ? `, thuộc ${houses} nhà. Xem từng nhà ở bảng "Các nhà" bên dưới` : `: ${owing.map((r) => esc(roomLabel(r))).join(', ')}`}.`;
  }
  const shown = owing.slice(0, 12).map((r) => esc(roomLabel(r))).join(', ');
  return `${owing.length} phòng chưa thanh toán hết: ${shown}${owing.length > 12 ? ` và ${owing.length - 12} phòng khác` : ''}`;
}

function roomsNote(rooms) {
  const occupied = rooms.filter((r) => r.status === 'occupied').length;
  return `${rooms.length} phòng: ${occupied} đang thuê, ${rooms.length - occupied} trống`;
}

/** Bảng so sánh nhanh các nhà (khi đang xem tất cả các nhà). */
function housesSection(period, cur) {
  const d = S();
  const rows = activeProps().map((p) => {
    const rooms = d.all.rooms.filter((r) => r.property_id === p.id);
    const ids = new Set(rooms.map((r) => r.id));
    const invs = period ? d.all.invoices.filter((i) => i.period === period && ids.has(i.room_id)) : [];
    const thu = sum(d.all.payments.filter((x) => ids.has(x.room_id) && x.date.startsWith(cur)), (x) => x.amount)
      + sum(d.all.transactions.filter((x) => x.type === 'thu' && x.property_id === p.id && x.date.startsWith(cur)), (x) => x.amount);
    const chi = sum(d.all.transactions.filter((x) => x.type === 'chi' && x.property_id === p.id && x.date.startsWith(cur)), (x) => x.amount);
    return {
      p,
      rooms: rooms.length,
      occupied: rooms.filter((r) => r.status === 'occupied').length,
      debt: sum(rooms, (r) => roomDebt(r.id)),
      billed: sum(invs, (i) => i.total),
      collected: sum(invs, (i) => i.paid),
      net: thu - chi,
    };
  });
  const shared = sum(d.all.transactions.filter((x) => !x.property_id && x.date.startsWith(cur)),
    (x) => (x.type === 'thu' ? x.amount : -x.amount));
  return `
    <section class="section" aria-labelledby="houses-title">
      <div class="section-head">
        <h2 class="section-title" id="houses-title">Các nhà</h2>
        <span class="section-note">Bấm vào một nhà để chỉ xem nhà đó</span>
      </div>
      <div class="sheet" data-houses>
        <table class="table responsive">
          <thead><tr><th>Nhà</th><th>Phòng</th><th class="num">Còn phải thu</th>
            ${period ? `<th class="num">Tiền tháng ${periodLabel(period)}</th>` : ''}<th class="num">Thu trừ chi tháng ${periodLabel(cur)}</th></tr></thead>
          <tbody>${rows.map((x) => {
            const pct = x.billed ? Math.min(100, Math.round((x.collected / x.billed) * 100)) : 0;
            return `
            <tr data-house="${x.p.id}" tabindex="0" aria-label="Xem riêng ${esc(houseName(x.p))}">
              <td class="strong"><span class="room-code">${houseTag(x.p)}${esc(x.p.name)}</span></td>
              <td data-label="Phòng">${x.rooms ? `${x.occupied}/${x.rooms} đang thuê` : '<span class="faint">Chưa có phòng</span>'}</td>
              <td class="num" data-label="Còn phải thu">${x.debt > 0 ? `<span class="due-text">${money(x.debt)}</span>` : '<span class="faint">0</span>'}</td>
              ${period ? `<td class="num" data-label="Tiền tháng ${periodLabel(period)}">${x.billed
                ? `${money(x.collected)} <span class="faint">/ ${money(x.billed)}</span><span class="mini-meter" role="img" aria-label="Đã thu ${pct}%"><span style="width:${pct}%"></span></span>`
                : '<span class="faint">Chưa lập</span>'}</td>` : ''}
              <td class="num" data-label="Thu trừ chi tháng ${periodLabel(cur)}">${x.net < 0 ? `<span class="due-text">−${money(-x.net)}</span>` : money(x.net)}</td>
            </tr>`;
          }).join('')}
          ${shared ? `
            <tr class="muted-row">
              <td class="strong">Khoản chung các nhà</td><td data-label="Phòng"></td><td class="num"></td>${period ? '<td class="num"></td>' : ''}
              <td class="num" data-label="Thu trừ chi tháng ${periodLabel(cur)}">${shared < 0 ? `−${money(-shared)}` : money(shared)}</td>
            </tr>` : ''}</tbody>
        </table>
      </div>
    </section>`;
}

function tile(r, period) {
  if (r.status === 'vacant') {
    return `
      <a class="tile vacant" href="#/phong/${r.id}">
        <div class="tile-top"><span class="tile-code">${esc(r.code)}</span></div>
        <div class="tile-name">Phòng trống</div>
        <div class="tile-foot faint">Giá thuê ${vnd(r.rent)}</div>
      </a>`;
  }
  const tenants = roomTenants(r.id);
  const people = sum(tenants, (t) => t.occupants || 1);
  const names = tenants.map((t) => t.name).join(', ');
  const debt = roomDebt(r.id);
  const credit = sum(tenants, (t) => Math.min(t.balance, 0));
  const inv = period ? roomPeriodInvoice(r.id, period) : null;
  const contracts = tenants.map(contractState).filter((c) => c && c.kind !== 'ok');
  const contract = contracts.sort((a, b) => a.days - b.days)[0];
  let foot = '';
  let stamp = '';
  if (debt > 0) {
    const oldest = oldestUnpaidPeriod(r.id);
    const label = oldest && period && oldest < period
      ? `nợ từ tháng ${periodLabel(oldest)}`
      : inv?.status === 'partial' ? 'còn thiếu' : 'chưa thu';
    foot = `<div class="tile-amount">${vnd(debt)}</div><div class="muted">${label}</div>`;
  } else if (inv) {
    const paidOn = lastPaymentDate(inv);
    foot = `<div class="muted">${vnd(inv.total)}</div>${credit < 0 ? `<div class="faint">Trả dư ${vnd(-credit)}</div>` : ''}`;
    stamp = `<span class="stamp" aria-label="Đã thu">Đã thu${paidOn ? `<small>${fmtDate(paidOn).slice(0, 5)}</small>` : ''}</span>`;
  } else {
    foot = `<div class="faint">Chưa có hoá đơn${period ? ` tháng ${periodLabel(period).slice(0, 2)}` : ''}</div>`;
  }
  return `
    <a class="tile ${debt > 0 ? 'has-due' : ''}" href="#/phong/${r.id}">
      <div class="tile-top"><span class="tile-code">${esc(r.code)}</span><span class="tile-people">${people} người</span></div>
      <div class="tile-name" title="${esc(names)}">${esc(names)}</div>
      ${contract ? `<div class="${contract.kind === 'expired' ? 'due-text' : 'warn-text'}" style="font-size:12.5px">Hợp đồng: ${esc(contract.label.toLowerCase())}</div>` : ''}
      <div class="tile-foot">${foot}</div>
      ${stamp}
    </a>`;
}

function buildAlerts(period) {
  const d = S();
  const items = [];
  for (const t of d.activeTenants) {
    const c = contractState(t);
    if (!c || c.kind === 'ok') continue;
    const code = roomLabel(t.room_id);
    items.push({
      icon: 'calendar',
      cls: c.kind === 'expired' ? 'due-text' : 'warn-text',
      title: `Hợp đồng phòng ${esc(code)} (${esc(t.name)}) ${c.kind === 'expired' ? 'đã hết hạn' : 'sắp hết hạn'}`,
      sub: `Ngày kết thúc ${fmtDate(t.end_date)}, ${esc(c.label.toLowerCase())}. Gia hạn bằng cách sửa ngày kết thúc trong hồ sơ người thuê.`,
      action: `<a class="btn sm" href="#/nguoi-thue/${t.id}">Xem</a>`,
    });
  }
  if (period) {
    const missing = roomsMissingInvoice(period);
    if (missing.length) {
      items.push({
        icon: 'receipt',
        cls: 'warn-text',
        title: `${missing.length} phòng chưa có hoá đơn tháng ${periodLabel(period)}`,
        sub: missing.map((r) => esc(roomLabel(r))).join(', '),
        action: `<a class="btn sm" href="#/hoa-don/${period}">Ghi điện nước</a>`,
      });
    }
    for (const r of d.rooms) {
      const oldest = oldestUnpaidPeriod(r.id);
      if (!oldest || oldest >= period) continue;
      items.push({
        icon: 'alert',
        cls: 'due-text',
        title: `Phòng ${esc(roomLabel(r))} còn nợ từ tháng ${periodLabel(oldest)}`,
        sub: `Tổng nợ ${vnd(roomDebt(r.id))}`,
        action: `<a class="btn sm" href="#/phong/${r.id}">Xem</a>`,
      });
    }
  }
  if (isOwner() && backupDue(d.meta.last_backup, d.meta.today)) {
    items.push({
      icon: 'download',
      cls: 'warn-text',
      title: d.meta.last_backup ? 'Đã lâu chưa tải bản sao lưu' : 'Chưa tải bản sao lưu lần nào',
      sub: `Lần gần nhất: ${esc(fmtBackup(d.meta.last_backup))}. Nên tải mỗi tháng một lần và cất ở nơi an toàn.`,
      action: '<button type="button" class="btn sm" data-act="backup">Tải bản sao lưu</button>',
    });
  }
  for (const t of d.tenants) {
    if (t.status !== 'left' || t.balance <= 0) continue;
    items.push({
      icon: 'user',
      title: `${esc(t.name)} (đã trả phòng ${esc(roomLabel(t.room_id))}) còn nợ ${vnd(t.balance)}`,
      sub: 'Nếu đã thu hoặc bỏ qua khoản này, mở hồ sơ để ghi nhận thanh toán hoặc miễn giảm.',
      action: `<a class="btn sm" href="#/nguoi-thue/${t.id}">Xem</a>`,
    });
  }
  return items;
}

function upgradeBanner(n) {
  if (!n) return '';
  const p = activeProps()[0] || property(S().properties[0]?.id);
  const code = p?.code || n.code || '';
  return `
    <div class="banner" role="status">
      ${icon('info')}
      <div class="banner-body">
        <div class="banner-title">App đã có thể quản lý nhiều nhà trọ</div>
        <p class="banner-text">Dữ liệu cũ của bạn được giữ nguyên trong <b>${esc(houseName({ name: n.property || p?.name || '' }))}</b> (mã ${esc(code)}).
          Nội dung chuyển khoản trên hoá đơn giờ có thêm mã nhà, ví dụ <b>${esc(code)} P01 T${esc(periodLabel(currentPeriod()).slice(0, 2))}</b>; bạn có thể đổi lại trong Cài đặt.</p>
      </div>
      <div class="banner-actions">
        <a class="btn sm" href="#/cai-dat">${icon('plus')}Thêm nhà</a>
        <button type="button" class="btn sm ghost" data-dismiss="upgrade_notice">Ẩn thông báo</button>
      </div>
    </div>`;
}

function importBanner(rep) {
  if (!rep) return '';
  // Đang xem riêng một nhà khác thì không nhắc chuyện nhập Excel của nhà kia.
  const cur = currentProp();
  if (multi() && cur && rep.property_id && rep.property_id !== cur.id) return '';
  const c = rep.counts || {};
  const reviewN = (rep.review || []).length;
  const house = rep.property_id && multi() ? property(rep.property_id) : null;
  return `
    <div class="banner" role="status">
      ${icon('info')}
      <div class="banner-body">
        <div class="banner-title">Đã nhập dữ liệu từ file Excel${house ? ` vào ${esc(houseName(house))}` : ''}</div>
        <p class="banner-text">${c.rooms ?? 0} phòng, ${c.tenants ?? 0} người đang thuê, ${c.invoices ?? 0} hoá đơn, ${c.payments ?? 0} lần thu tiền và ${c.transactions ?? 0} khoản thu chi.${reviewN ? ` Có ${reviewN} mục bạn nên kiểm tra lại.` : ''}</p>
      </div>
      <div class="banner-actions">
        <button type="button" class="btn sm" data-act="import-details">Xem chi tiết</button>
        <button type="button" class="btn sm ghost" data-dismiss="import_report">Ẩn thông báo</button>
      </div>
    </div>`;
}

function showImportReport(rep) {
  const list = (items) => `<ul class="details-list">${items.join('')}</ul>`;
  const review = (rep.review || []).map((x) => `<li><b>${esc(x.room)}</b>: ${esc(x.message)}</li>`);
  const notes = (rep.notes || []).map((x) => `<li>${esc(x)}</li>`);
  const warnings = (rep.warnings || []).map((x) => `<li>${esc(x)}</li>`);
  modal({
    title: 'Kết quả nhập từ Excel',
    size: 'wide',
    body: `
      ${review.length ? `<h3 class="section-title" style="margin-bottom:4px">Nên kiểm tra lại</h3>${list(review)}` : ''}
      ${notes.length ? `<h3 class="section-title" style="margin:18px 0 4px">Ghi chú</h3>${list(notes)}` : ''}
      ${warnings.length ? `<h3 class="section-title" style="margin:18px 0 4px">Cảnh báo</h3>${list(warnings)}` : ''}
      <p class="faint" style="margin-top:16px;font-size:13px">Nhập lúc ${esc((rep.imported_at || '').replace('T', ' '))}.</p>`,
    foot: '<button type="button" class="btn primary" data-close>Đóng</button>',
  });
}
