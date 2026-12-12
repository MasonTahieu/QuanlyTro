// Danh sách người thuê và hồ sơ từng người.
import {
  balanceHTML, contractChip, emptyState, houseTag, pageHead, residenceText, roomCell, statusChip, tenantChip, usage,
} from '../common.js';
import { deleteTenant, openMoveOut, openTenantForm } from '../forms.js';
import { openCt01 } from '../ct01.js';
import { openInvoiceForm, openPayment } from '../invoice.js';
import {
  S, invoice as getInvoice, isOwner, multi, room, roomLabel, roomProp, tenant, tenantInvoices,
} from '../store.js';
import { icon, seg, showError } from '../ui.js';
import { esc, fmtDate, matches, money, periodLabel, vnd } from '../util.js';

export const title = (route) => (route.id ? tenant(Number(route.id))?.name || 'Người thuê' : 'Người thuê');

const view = { filter: 'active', q: '' };

export function render(el, route) {
  if (route.id) renderDetail(el, Number(route.id));
  else renderList(el);
}

// ---------------------------------------------------------------------------
function filtered() {
  const d = S();
  let list = d.tenants;
  if (view.filter === 'active') list = list.filter((t) => t.status === 'active');
  else if (view.filter === 'left') list = list.filter((t) => t.status === 'left');
  if (view.q) {
    list = list.filter((t) => matches(`${t.name} ${t.phone} ${t.id_number} ${roomLabel(t.room_id)} ${roomProp(t.room_id)?.name || ''} ${t.vehicle}`, view.q));
  }
  const order = new Map(d.properties.map((p, i) => [p.id, i]));
  const house = (t) => order.get(room(t.room_id)?.property_id) ?? 999;
  const code = (t) => room(t.room_id)?.code || '';
  return [...list].sort((a, b) => (a.status === b.status ? 0 : a.status === 'active' ? -1 : 1)
    || house(a) - house(b) || code(a).localeCompare(code(b), 'vi', { numeric: true }) || a.name.localeCompare(b.name, 'vi'));
}

function renderList(el) {
  const d = S();
  const active = d.tenants.filter((t) => t.status === 'active').length;
  const left = d.tenants.length - active;
  const people = d.activeTenants.reduce((s, t) => s + (t.occupants || 1), 0);
  el.innerHTML = `
    ${pageHead({
      title: 'Người thuê',
      sub: `${active} người thuê đang ở (${people} người)`,
      actions: `<button type="button" class="btn primary" data-act="add">${icon('plus')}Thêm người thuê</button>`,
    })}
    <div class="toolbar">
      ${seg('filter', [
        { value: 'active', label: 'Đang thuê', n: active },
        { value: 'left', label: 'Đã trả phòng', n: left },
        { value: 'all', label: 'Tất cả', n: d.tenants.length },
      ], view.filter)}
      <span class="spacer"></span>
      <label class="search">${icon('search')}<span class="sr-only">Tìm người thuê</span>
        <input class="input" type="search" data-q value="${esc(view.q)}" placeholder="Tìm tên, SĐT, CCCD, phòng"></label>
    </div>
    <div class="sheet" data-list></div>`;
  const listBox = el.querySelector('[data-list]');
  const drawList = () => {
    const list = filtered();
    listBox.innerHTML = list.length ? `
      <table class="table responsive">
        <thead><tr><th>Họ tên</th><th>Phòng</th><th>CCCD</th><th>Hợp đồng</th><th class="num">Tiền cọc</th><th class="num">Công nợ</th></tr></thead>
        <tbody>${list.map((t) => `
          <tr data-href="#/nguoi-thue/${t.id}" tabindex="0">
            <td class="strong">${esc(t.name)}${t.phone ? `<span class="sub">${esc(t.phone)}</span>` : ''}</td>
            <td data-label="Phòng">${roomCell(t.room_id)}${t.status === 'left' ? ' <span class="faint">(đã trả)</span>' : ''}</td>
            <td data-label="CCCD">${esc(t.id_number || '')}</td>
            <td data-label="Hợp đồng">${contractText(t)}</td>
            <td class="num" data-label="Tiền cọc">${money(t.deposit)}</td>
            <td class="num" data-label="Công nợ">${t.balance ? balanceHTML(t.balance) : ''}</td>
          </tr>`).join('')}</tbody>
      </table>` : emptyState(view.q ? 'Không tìm thấy người thuê phù hợp' : 'Chưa có người thuê nào ở mục này');
  };
  drawList();
  el.querySelector('[data-act=add]').addEventListener('click', () => openTenantForm());
  el.querySelector('[data-seg=filter]').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    view.filter = b.dataset.value;
    el.querySelectorAll('[data-seg=filter] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    drawList();
  });
  el.querySelector('[data-q]').addEventListener('input', (e) => {
    view.q = e.target.value;
    drawList();
  });
}

function contractText(t) {
  if (t.status === 'left') return `<span class="faint">Trả phòng ${t.move_out_date ? fmtDate(t.move_out_date) : ''}</span>`;
  if (!t.start_date && !t.end_date) return '<span class="faint">—</span>';
  return `${t.start_date ? fmtDate(t.start_date) : '?'} đến ${t.end_date ? fmtDate(t.end_date) : '?'} ${contractChip(t)}`;
}

// ---------------------------------------------------------------------------
function renderDetail(el, id) {
  const d = S();
  const t = tenant(id);
  if (!t) {
    el.innerHTML = pageHead({ title: 'Không tìm thấy người thuê', back: { href: '#/nguoi-thue', label: 'Người thuê' } })
      + `<div class="sheet">${emptyState('Người thuê này không còn trong danh sách.')}</div>`;
    return;
  }
  const r = room(t.room_id);
  const house = roomProp(t.room_id);
  const invs = [...tenantInvoices(id)].sort((a, b) => b.period.localeCompare(a.period) || b.id - a.id);
  const pays = [...(d.paymentsByTenant.get(id) || [])].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const payable = invs.find((i) => i.due > 0);
  const active = t.status === 'active';
  const canDelete = !invs.length && !pays.length && isOwner();
  const balanceLabel = t.balance > 0 ? 'Còn nợ' : t.balance < 0 ? 'Trả dư' : 'Công nợ';

  el.innerHTML = `
    ${pageHead({
      back: { href: '#/nguoi-thue', label: 'Người thuê' },
      title: t.name,
      sub: `${tenantChip(t)}&ensp;${multi() && house ? `<span class="room-code">${houseTag(house)}${esc(house.name)}</span>,&ensp;` : ''}Phòng <a href="#/phong/${t.room_id}">${esc(r?.code || '')}</a> ${contractChip(t)}`,
      actions: `
        ${active ? `<button type="button" class="btn" data-act="invoice">${icon('receipt')}Lập hoá đơn</button>` : ''}
        <button type="button" class="btn" data-act="edit">${icon('edit')}Sửa</button>
        <button type="button" class="btn" data-act="ct01">${icon('download')}Tờ khai tạm trú</button>
        ${active ? `<button type="button" class="btn" data-act="moveout">${icon('exit')}Trả phòng</button>` : ''}
        ${canDelete ? `<button type="button" class="btn danger" data-act="delete">${icon('trash')}Xoá</button>` : ''}`,
    })}

    <div class="hero">
      <section class="hero-card">
        <div class="hero-label">${balanceLabel}</div>
        <div class="hero-figure num ${t.balance > 0 ? 'due-text' : ''}">${money(Math.abs(t.balance))}<span class="unit">đ</span></div>
        <p class="hero-line">${t.invoice_count} hoá đơn, tổng ${vnd(t.billed)}. Đã trả ${vnd(t.paid)}.</p>
        ${t.balance < 0 ? '<p class="hero-line">Số trả dư sẽ được trừ vào hoá đơn kế tiếp.</p>' : ''}
        ${payable ? `<div class="hero-actions"><button type="button" class="btn stamp-btn" data-act="pay">${icon('cash')}Thu tiền</button></div>` : ''}
      </section>
      <section class="hero-card">
        <div class="info-grid">
          <div><span>Số điện thoại</span><b>${t.phone ? `<a href="tel:${esc(t.phone.replace(/[^\d+]/g, ''))}">${esc(t.phone)}</a>` : '—'}</b></div>
          <div><span>Số CCCD</span><b>${esc(t.id_number || '—')}</b></div>
          <div><span>Ngày sinh</span><b>${t.birth_date ? fmtDate(t.birth_date) : '—'}</b></div>
          <div><span>Giới tính</span><b>${esc(t.gender || '—')}</b></div>
          ${t.email ? `<div><span>Email</span><b>${esc(t.email)}</b></div>` : ''}
          <div><span>Số người ở</span><b>${t.occupants || 1}</b></div>
          <div><span>Ngày vào ở</span><b>${t.start_date ? fmtDate(t.start_date) : '—'}</b></div>
          <div><span>Hợp đồng đến</span><b>${t.end_date ? fmtDate(t.end_date) : '—'}</b></div>
          <div><span>Tiền cọc</span><b>${vnd(t.deposit)}</b></div>
          ${t.status === 'left' ? `<div><span>Đã hoàn cọc</span><b>${t.deposit_refund != null ? vnd(t.deposit_refund) : '—'}</b></div>` : ''}
          <div><span>Xe</span><b>${esc(t.vehicle || '—')}</b></div>
          <div><span>Tạm trú</span><b>${esc(residenceText(t))}</b></div>
        </div>
        ${t.hometown ? `<p style="margin-top:12px"><span class="muted">Quê quán:</span> ${esc(t.hometown)}</p>` : ''}
        ${t.note ? `<p style="margin-top:6px;white-space:pre-line"><span class="muted">Ghi chú:</span> ${esc(t.note)}</p>` : ''}
      </section>
    </div>

    <section class="section" style="margin-top:0" aria-labelledby="inv-title">
      <div class="section-head"><h2 class="section-title" id="inv-title">Hoá đơn</h2><span class="section-note">${invs.length} hoá đơn</span></div>
      <div class="sheet">
        ${invs.length ? `
          <table class="table responsive">
            <thead><tr><th>Tháng</th><th class="num">Điện</th><th class="num">Nước</th><th class="num">Tổng tiền</th><th class="num">Đã thu</th><th class="num">Còn lại</th><th>Trạng thái</th></tr></thead>
            <tbody>${invs.map((i) => `
              <tr data-inv="${i.id}" tabindex="0">
                <td class="strong">${periodLabel(i.period)}${i.room_id !== t.room_id ? `<span class="sub">Phòng ${esc(multi() ? `${roomProp(i.room_id)?.code || ''} ${room(i.room_id)?.code || ''}` : room(i.room_id)?.code || '')}</span>` : ''}</td>
                <td class="num" data-label="Điện">${usage(i, 'elec')}</td>
                <td class="num" data-label="Nước">${usage(i, 'water')}</td>
                <td class="num" data-label="Tổng tiền">${money(i.total)}</td>
                <td class="num" data-label="Đã thu">${money(i.paid)}</td>
                <td class="num" data-label="Còn lại">${i.remaining > 0 ? `<span class="due-text">${money(i.remaining)}</span>` : ''}</td>
                <td>${statusChip(i)}</td>
              </tr>`).join('')}</tbody>
          </table>` : emptyState('Chưa có hoá đơn nào')}
      </div>
    </section>

    <section class="section" aria-labelledby="pay-title">
      <div class="section-head"><h2 class="section-title" id="pay-title">Lịch sử trả tiền</h2><span class="section-note">${pays.length} lần</span></div>
      <div class="sheet">
        ${pays.length ? `
          <table class="table responsive">
            <thead><tr><th>Ngày</th><th>Hoá đơn</th><th>Hình thức</th><th>Ghi chú</th><th class="num">Số tiền</th></tr></thead>
            <tbody>${pays.map((p) => {
              const inv = p.invoice_id ? getInvoice(p.invoice_id) : null;
              return `
                <tr ${inv ? `data-inv="${inv.id}" tabindex="0"` : ''}>
                  <td class="nowrap strong">${fmtDate(p.date)}</td>
                  <td data-label="Hoá đơn">${inv ? `Tháng ${periodLabel(inv.period)}` : '—'}</td>
                  <td data-label="Hình thức">${esc(p.method || '—')}</td>
                  <td data-label="Ghi chú">${esc(p.note)}</td>
                  <td class="num" data-label="Số tiền">${money(p.amount)}</td>
                </tr>`;
            }).join('')}</tbody>
          </table>` : emptyState('Chưa có lần trả tiền nào')}
      </div>
    </section>`;

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    try {
      switch (b.dataset.act) {
        case 'pay': openPayment(payable.id); break;
        case 'invoice': openInvoiceForm({ roomId: t.room_id, tenantId: t.id }); break;
        case 'edit': openTenantForm({ tenant: t }); break;
        case 'moveout': openMoveOut(t); break;
        case 'ct01': openCt01(t.id); break;
        case 'delete': if (await deleteTenant(t)) location.hash = '#/nguoi-thue'; break;
        default:
      }
    } catch (err) { showError(err); }
  });
}
