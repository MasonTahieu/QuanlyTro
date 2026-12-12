// Danh sách phòng và trang chi tiết từng phòng.
import {
  balanceHTML, byHouse, contractChip, emptyState, houseTag, pageHead, residenceText, roomTitle, statusChip, usage,
} from '../common.js';
import { deleteRoom, openMoveOut, openRoomForm, openTenantForm, openTxForm } from '../forms.js';
import { openCt01 } from '../ct01.js';
import { openInvoiceForm } from '../invoice.js';
import {
  S, currentProp, houseName, isOwner, multi, room, roomDebt, roomInvoices, roomLabel, roomProp, roomSettings, roomTenants,
} from '../store.js';
import { icon, seg, showError } from '../ui.js';
import { esc, fmtDate, money, num, periodLabel, sum, vnd } from '../util.js';

export const title = (route) => (route.id ? `Phòng ${roomLabel(Number(route.id)) || ''}` : 'Phòng');

const TABLE_HEAD = '<thead><tr><th>Phòng</th><th>Người thuê</th><th class="num">Số người</th><th class="num">Giá thuê</th><th>Hợp đồng đến</th><th class="num">Còn nợ</th></tr></thead>';

const view = { filter: 'all' };

export function render(el, route) {
  if (route.id) renderDetail(el, Number(route.id));
  else renderList(el);
}

// ---------------------------------------------------------------------------
function renderList(el) {
  const d = S();
  const occupied = d.rooms.filter((r) => r.status === 'occupied');
  const vacant = d.rooms.filter((r) => r.status === 'vacant');
  const list = view.filter === 'occupied' ? occupied : view.filter === 'vacant' ? vacant : d.rooms;
  el.innerHTML = `
    ${pageHead({
      title: 'Phòng',
      sub: `${d.rooms.length} phòng: ${occupied.length} đang thuê, ${vacant.length} trống`,
      actions: isOwner() ? `<button type="button" class="btn primary" data-act="add">${icon('plus')}Thêm phòng</button>` : '',
    })}
    <div class="toolbar">
      ${seg('filter', [
        { value: 'all', label: 'Tất cả', n: d.rooms.length },
        { value: 'occupied', label: 'Đang thuê', n: occupied.length },
        { value: 'vacant', label: 'Phòng trống', n: vacant.length },
      ], view.filter)}
    </div>
    ${list.length
      ? byHouse(list, (r) => r.id, (rooms) => `
        <div class="sheet"><table class="table responsive">${TABLE_HEAD}<tbody>${rooms.map(rowHTML).join('')}</tbody></table></div>`,
      (p, rooms) => `${rooms.length} phòng`)
      : `<div class="sheet">${emptyState(
        d.rooms.length ? 'Không có phòng nào ở mục này' : currentProp() && multi() ? `${houseName(currentProp(), { cap: true })} chưa có phòng nào` : 'Chưa có phòng nào',
        d.rooms.length ? '' : 'Bấm "Thêm phòng" để bắt đầu.',
      )}</div>`}`;
  el.querySelector('[data-act=add]')?.addEventListener('click', () => openRoomForm());
  el.querySelector('[data-seg=filter]').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    view.filter = b.dataset.value;
    renderList(el);
  });
}

function rowHTML(r) {
  const tenants = roomTenants(r.id);
  const main = tenants[0];
  const debt = roomDebt(r.id);
  const sub = [r.name && r.name !== r.code ? r.name : '', r.floor ? `Tầng ${r.floor}` : ''].filter(Boolean).join(', ');
  return `
    <tr data-href="#/phong/${r.id}" tabindex="0">
      <td class="strong">${esc(r.code)}${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</td>
      <td data-label="Người thuê">${main ? `${esc(tenants.map((t) => t.name).join(', '))}${main.phone ? `<span class="sub">${esc(main.phone)}</span>` : ''}` : '<span class="faint">Phòng trống</span>'}</td>
      <td class="num" data-label="Số người">${tenants.length ? sum(tenants, (t) => t.occupants || 1) : ''}</td>
      <td class="num" data-label="Giá thuê">${money(r.rent)}</td>
      <td data-label="Hợp đồng đến">${main?.end_date ? `${fmtDate(main.end_date)} ${contractChip(main)}` : ''}</td>
      <td class="num" data-label="Còn nợ">${debt > 0 ? `<span class="due-text">${money(debt)}</span>` : ''}</td>
    </tr>`;
}

// ---------------------------------------------------------------------------
function renderDetail(el, id) {
  const d = S();
  const r = room(id);
  if (!r) {
    el.innerHTML = pageHead({ title: 'Không tìm thấy phòng', back: { href: '#/phong', label: 'Phòng' } })
      + `<div class="sheet">${emptyState('Phòng này không còn trong danh sách.')}</div>`;
    return;
  }
  const tenants = roomTenants(id);
  const former = d.all.tenants.filter((t) => t.room_id === id && t.status === 'left')
    .sort((a, b) => (b.move_out_date || '').localeCompare(a.move_out_date || ''));
  const invs = [...roomInvoices(id)].sort((a, b) => b.period.localeCompare(a.period) || b.id - a.id);
  const txs = d.all.transactions.filter((x) => x.room_id === id).sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const services = roomSettings(id).services || [];
  const house = roomProp(id);
  const svc = (r.services ? services.filter((s) => r.services.includes(s.id)) : services)
    .map((s) => `${s.name} ${money(s.price)} đ/${s.per === 'person' ? 'người' : 'phòng'}`).join(', ') || 'Không có';
  const canDelete = !tenants.length && !former.length && !invs.length;
  const debt = roomDebt(id);
  const subParts = [
    multi() && house ? `<span class="room-code">${houseTag(house)}${esc(house.name)}</span>` : '',
    r.status === 'occupied' ? '<span class="chip pen">Đang thuê</span>' : '<span class="chip muted">Phòng trống</span>',
    `Giá thuê ${vnd(r.rent)}/tháng`,
    debt > 0 ? `<span class="due-text">Còn nợ ${vnd(debt)}</span>` : '',
  ].filter(Boolean);

  el.innerHTML = `
    ${pageHead({
      back: { href: '#/phong', label: 'Phòng' },
      title: `Phòng ${roomTitle(r)}`,
      sub: subParts.join('&ensp;'),
      actions: `
        ${tenants.length ? `<button type="button" class="btn primary" data-act="invoice">${icon('receipt')}Lập hoá đơn</button>` : ''}
        ${isOwner() ? `<button type="button" class="btn" data-act="edit">${icon('edit')}Sửa phòng</button>` : ''}
        ${canDelete && isOwner() ? `<button type="button" class="btn danger" data-act="delete">${icon('trash')}Xoá phòng</button>` : ''}`,
    })}

    <section class="section" style="margin-top:0" aria-labelledby="t-title">
      <div class="section-head">
        <h2 class="section-title" id="t-title">Người đang thuê</h2>
        ${tenants.length ? `<button type="button" class="btn sm" data-act="add-tenant">${icon('plus')}Thêm người ở cùng</button>` : ''}
      </div>
      ${tenants.length ? tenants.map(personCard).join('') + missingNote(tenants) : `<div class="sheet">${emptyState('Phòng đang trống', 'Thêm người thuê khi có khách vào ở.', `<button type="button" class="btn primary" data-act="add-tenant">${icon('plus')}Thêm người thuê</button>`)}</div>`}
    </section>

    <section class="section" aria-labelledby="inv-title">
      <div class="section-head"><h2 class="section-title" id="inv-title">Hoá đơn</h2><span class="section-note">${invs.length} hoá đơn</span></div>
      <div class="sheet">
        ${invs.length ? `
          <table class="table responsive">
            <thead><tr><th>Tháng</th><th>Người thuê</th><th class="num">Điện</th><th class="num">Nước</th><th class="num">Tổng tiền</th><th class="num">Đã thu</th><th>Trạng thái</th></tr></thead>
            <tbody>${invs.map((i) => `
              <tr data-inv="${i.id}" tabindex="0">
                <td class="strong">${periodLabel(i.period)}</td>
                <td data-label="Người thuê">${esc(i.tenant_name || '—')}</td>
                <td class="num" data-label="Điện">${usage(i, 'elec')}</td>
                <td class="num" data-label="Nước">${usage(i, 'water')}</td>
                <td class="num" data-label="Tổng tiền">${money(i.total)}</td>
                <td class="num" data-label="Đã thu">${money(i.paid)}</td>
                <td>${statusChip(i)}</td>
              </tr>`).join('')}</tbody>
          </table>` : emptyState('Chưa có hoá đơn nào')}
      </div>
    </section>

    <section class="section" aria-labelledby="info-title">
      <div class="section-head"><h2 class="section-title" id="info-title">Thông tin phòng</h2></div>
      <div class="sheet pad">
        <div class="info-grid">
          ${multi() && house ? `<div><span>Nhà</span><b>${esc(house.name)}</b></div>` : ''}
          <div><span>Mã phòng</span><b>${esc(r.code)}</b></div>
          <div><span>Tên phòng</span><b>${esc(r.name || r.code)}</b></div>
          <div><span>Tầng / khu</span><b>${esc(r.floor || '—')}</b></div>
          <div><span>Diện tích</span><b>${r.area ? `${num(r.area)} m²` : '—'}</b></div>
          <div><span>Giá thuê</span><b>${vnd(r.rent)}</b></div>
          <div><span>Chỉ số điện ban đầu</span><b>${r.elec_start ?? '—'}</b></div>
          <div><span>Chỉ số nước ban đầu</span><b>${r.water_start ?? '—'}</b></div>
        </div>
        <p style="margin-top:14px"><span class="muted">Phí dịch vụ:</span> ${esc(svc)}</p>
        ${r.note ? `<p style="margin-top:6px;white-space:pre-line"><span class="muted">Ghi chú:</span> ${esc(r.note)}</p>` : ''}
      </div>
    </section>

    ${former.length ? `
      <section class="section" aria-labelledby="former-title">
        <div class="section-head"><h2 class="section-title" id="former-title">Người thuê trước đây</h2></div>
        <div class="sheet">
          <table class="table responsive">
            <thead><tr><th>Họ tên</th><th>Thời gian ở</th><th class="num">Tiền cọc</th><th class="num">Công nợ</th></tr></thead>
            <tbody>${former.map((t) => `
              <tr data-href="#/nguoi-thue/${t.id}" tabindex="0">
                <td class="strong">${esc(t.name)}</td>
                <td data-label="Thời gian ở">${t.start_date ? fmtDate(t.start_date) : '?'} đến ${t.move_out_date ? fmtDate(t.move_out_date) : '?'}</td>
                <td class="num" data-label="Tiền cọc">${money(t.deposit)}</td>
                <td class="num" data-label="Công nợ">${balanceHTML(t.balance)}</td>
              </tr>`).join('')}</tbody>
          </table>
        </div>
      </section>` : ''}

    <section class="section" aria-labelledby="tx-title">
      <div class="section-head">
        <h2 class="section-title" id="tx-title">Thu chi khác của phòng</h2>
        <button type="button" class="btn sm" data-act="add-chi">${icon('plus')}Ghi khoản chi</button>
      </div>
      <div class="sheet">
        ${txs.length ? `
          <table class="table responsive">
            <thead><tr><th>Ngày</th><th>Nội dung</th><th>Hạng mục</th><th class="num">Thu</th><th class="num">Chi</th></tr></thead>
            <tbody>${txs.map((x) => `
              <tr data-tx="${x.id}" tabindex="0">
                <td class="nowrap">${fmtDate(x.date)}</td>
                <td>${esc(x.content)}${x.note ? `<span class="sub">${esc(x.note)}</span>` : ''}</td>
                <td data-label="Hạng mục">${esc(x.category)}</td>
                <td class="num" data-label="Thu">${x.type === 'thu' ? money(x.amount) : ''}</td>
                <td class="num" data-label="Chi">${x.type === 'chi' ? money(x.amount) : ''}</td>
              </tr>`).join('')}</tbody>
          </table>` : '<p class="empty">Chưa có khoản thu chi nào gắn với phòng này (sửa chữa, mua sắm...).</p>'}
      </div>
    </section>`;

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    const txRow = !b && e.target.closest('tr[data-tx]');
    if (txRow) {
      openTxForm({ tx: d.all.transactions.find((x) => x.id === Number(txRow.dataset.tx)) });
      return;
    }
    if (!b) return;
    try {
      if (b.dataset.editTenant) openTenantForm({ tenant: d.tenantById.get(Number(b.dataset.editTenant)) });
      else if (b.dataset.ct01) openCt01(Number(b.dataset.ct01));
      else if (b.dataset.moveout) openMoveOut(d.tenantById.get(Number(b.dataset.moveout)));
      else if (b.dataset.act === 'invoice') openInvoiceForm({ roomId: id });
      else if (b.dataset.act === 'edit') openRoomForm(r);
      else if (b.dataset.act === 'add-tenant') openTenantForm({ roomId: id });
      else if (b.dataset.act === 'add-chi') openTxForm({ type: 'chi', roomId: id });
      else if (b.dataset.act === 'delete') {
        if (await deleteRoom(r)) location.hash = '#/phong';
      }
    } catch (err) { showError(err); }
  });
  el.addEventListener('keydown', (e) => {
    const row = e.target.closest?.('tr[data-tx]');
    if (row && e.key === 'Enter') openTxForm({ tx: d.all.transactions.find((x) => x.id === Number(row.dataset.tx)) });
  });
}

function personCard(t) {
  return `
    <div class="sheet person">
      <div class="person-head">
        <div>
          <a class="person-name" href="#/nguoi-thue/${t.id}">${esc(t.name)}</a> ${contractChip(t)}
          <div class="person-meta">
            ${t.phone ? `<a href="tel:${esc(t.phone.replace(/[^\d+]/g, ''))}">${icon('phone')}${esc(t.phone)}</a>` : '<span class="faint">Chưa có số điện thoại</span>'}
            ${t.id_number ? `<span>CCCD ${esc(t.id_number)}</span>` : '<span class="faint">Chưa có CCCD</span>'}
          </div>
        </div>
        <div class="head-actions">
          <button type="button" class="btn sm" data-edit-tenant="${t.id}">${icon('edit')}Sửa</button>
          <button type="button" class="btn sm" data-ct01="${t.id}">${icon('download')}Tờ khai tạm trú</button>
          <button type="button" class="btn sm" data-moveout="${t.id}">${icon('exit')}Trả phòng</button>
        </div>
      </div>
      <div class="info-grid">
        <div><span>Số người ở</span><b>${t.occupants || 1}</b></div>
        ${t.birth_date ? `<div><span>Ngày sinh</span><b>${fmtDate(t.birth_date)}</b></div>` : ''}
        ${t.gender ? `<div><span>Giới tính</span><b>${esc(t.gender)}</b></div>` : ''}
        ${t.hometown ? `<div class="wide"><span>Quê quán / thường trú</span><b>${esc(t.hometown)}</b></div>` : ''}
        ${t.vehicle ? `<div><span>Xe</span><b>${esc(t.vehicle)}</b></div>` : ''}
        <div><span>Ngày vào ở</span><b>${t.start_date ? fmtDate(t.start_date) : '—'}</b></div>
        <div><span>Hợp đồng đến</span><b>${t.end_date ? fmtDate(t.end_date) : '—'}</b></div>
        <div><span>Tiền cọc</span><b>${vnd(t.deposit)}</b></div>
        <div><span>Công nợ</span><b>${balanceHTML(t.balance)}</b></div>
        <div class="wide"><span>Tạm trú</span><b>${esc(residenceText(t))}</b></div>
      </div>
    </div>`;
}

/** Hồ sơ khai nhiều người ở nhưng mới có tên một người: nhắc thêm thông tin từng người. */
function missingNote(tenants) {
  const missing = sum(tenants, (t) => Math.max((t.occupants || 1) - 1, 0));
  if (!missing) return '';
  const total = sum(tenants, (t) => t.occupants || 1);
  return `
    <div class="sheet pad missing-people">
      <p><b>Phòng tính ${total} người, mới có thông tin ${tenants.length} người.</b>
        Bấm "Thêm người ở cùng" để ghi họ tên, số điện thoại, CCCD, ngày sinh, quê quán của ${missing} người còn lại
        (cần khi đăng ký tạm trú). Số người của phòng và tiền tính theo đầu người không đổi.</p>
      <button type="button" class="btn sm" data-act="add-tenant">${icon('plus')}Thêm người ở cùng</button>
    </div>`;
}
