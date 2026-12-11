// Báo cáo năm: thu chi theo tháng, doanh thu theo phòng, chi theo hạng mục.
// Bấm vào một tháng (hoặc dòng "Cả năm") để xem từng khoản thu chi: xem views/ledger.js.
import { barChart } from '../chart.js';
import { emptyState, pageHead } from '../common.js';
import { S, currentProp, isOwner, multi, room, roomLabel, setScope, showHouse } from '../store.js';
import { downloadExcel } from '../download.js';
import { bindYearPicker, icon, showError, yearPicker } from '../ui.js';
import { currentPeriod, esc, money, sum, vnd } from '../util.js';
import { addTx, houseButton, houseTotals, isScope, renderPeriod, resetFilters, scopeLabel } from './ledger.js';

export const title = (route) => (route.id && isScope(route.id) ? `Thu chi ${scopeLabel(route.id)}` : 'Báo cáo');

const view = { year: null };
const COLOR_THU = '#2b44b5';
const COLOR_CHI = '#e07a2e';

export function render(el, route) {
  if (route.id) {
    if (!isScope(route.id)) { location.replace('#/bao-cao'); return; }
    // Nút "Báo cáo năm …" ở trang tháng quay về đúng năm của tháng đó.
    view.year = Number(route.id.slice(0, 4));
    renderPeriod(el, route.id);
    return;
  }
  resetFilters();
  renderYear(el);
}

function renderYear(el) {
  const d = S();
  if (!view.year) view.year = Number(currentPeriod().slice(0, 4));
  const y = String(view.year);
  const cur = currentPeriod();
  const months = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);

  const rows = months.map((m) => {
    const thuPhong = sum(d.payments.filter((p) => p.date.startsWith(m)), (p) => p.amount);
    const thuKhac = sum(d.transactions.filter((x) => x.type === 'thu' && x.date.startsWith(m)), (x) => x.amount);
    const chi = sum(d.transactions.filter((x) => x.type === 'chi' && x.date.startsWith(m)), (x) => x.amount);
    const billed = sum(d.invoices.filter((i) => i.period === m), (i) => i.total);
    return { m, thuPhong, thuKhac, thu: thuPhong + thuKhac, chi, net: thuPhong + thuKhac - chi, billed };
  });
  const shown = rows.filter((r) => r.m <= cur || r.thu || r.chi || r.billed);
  const T = {
    thuPhong: sum(rows, (r) => r.thuPhong),
    thuKhac: sum(rows, (r) => r.thuKhac),
    thu: sum(rows, (r) => r.thu),
    chi: sum(rows, (r) => r.chi),
    net: sum(rows, (r) => r.net),
    billed: sum(rows, (r) => r.billed),
  };

  // doanh thu theo phòng (theo kỳ hoá đơn trong năm)
  const yearInvs = d.invoices.filter((i) => i.period.startsWith(y));
  const byRoom = new Map();
  for (const i of yearInvs) {
    const acc = byRoom.get(i.room_id) || { rent: 0, elec: 0, water: 0, other: 0, total: 0, paid: 0, remaining: 0, n: 0 };
    acc.rent += i.rent;
    acc.elec += i.elec_amount;
    acc.water += i.water_amount;
    acc.other += i.total - i.rent - i.elec_amount - i.water_amount;
    acc.total += i.total;
    acc.paid += i.paid;
    acc.remaining += Math.max(i.remaining, 0);
    acc.n += 1;
    byRoom.set(i.room_id, acc);
  }
  const order = new Map(d.properties.map((p, i) => [p.id, i]));
  const roomRows = [...byRoom.entries()]
    .map(([rid, acc]) => ({ code: roomLabel(rid) || '?', house: order.get(room(rid)?.property_id) ?? 999, ...acc }))
    .sort((a, b) => a.house - b.house || a.code.localeCompare(b.code, 'vi', { numeric: true }));
  const R = ['rent', 'elec', 'water', 'other', 'total', 'paid', 'remaining'].reduce((o, k) => ({ ...o, [k]: sum(roomRows, (r) => r[k]) }), {});

  // chi theo hạng mục
  const cats = new Map();
  for (const x of d.transactions) {
    if (x.type !== 'chi' || !x.date.startsWith(y)) continue;
    cats.set(x.category, (cats.get(x.category) || 0) + x.amount);
  }
  const catRows = [...cats.entries()].sort((a, b) => b[1] - a[1]);
  const catMax = Math.max(1, ...catRows.map((c) => c[1]));
  const hasData = T.thu || T.chi || T.billed;
  const houses = showHouse() ? houseTotals(y) : null;
  const drill = (label) => `<span class="drill">${label}${icon('right')}</span>`;

  el.innerHTML = `
    ${pageHead({
      title: `Báo cáo năm ${y}`,
      sub: 'Tiền thu tính theo ngày nhận tiền thực tế; doanh thu theo phòng tính theo tháng của hoá đơn.',
      actions: `
        ${yearPicker(view.year)}
        ${isOwner() ? `<button type="button" class="btn" data-act="export">${icon('download')}Xuất Excel${currentProp() && multi() ? ` nhà ${esc(currentProp().code)}` : ''}</button>` : ''}
        <button type="button" class="btn" data-act="add-thu">${icon('plus')}Khoản thu</button>
        <button type="button" class="btn primary" data-act="add-chi">${icon('plus')}Khoản chi</button>`,
    })}
    <div class="stats four">
      <div class="stat"><div class="stat-label">Tổng thu</div><div class="stat-value">${vnd(T.thu)}</div>
        <div class="stat-sub">Tiền phòng ${vnd(T.thuPhong)}, thu khác ${vnd(T.thuKhac)}</div></div>
      <div class="stat"><div class="stat-label">Tổng chi</div><div class="stat-value">${vnd(T.chi)}</div></div>
      <div class="stat"><div class="stat-label">Lợi nhuận</div><div class="stat-value ${T.net < 0 ? 'due-text' : ''}">${T.net < 0 ? '−' : ''}${vnd(Math.abs(T.net))}</div>
        <div class="stat-sub">Tổng thu trừ tổng chi</div></div>
      <div class="stat"><div class="stat-label">Tiền hoá đơn đã lập</div><div class="stat-value">${vnd(T.billed)}</div>
        <div class="stat-sub">Còn nợ ${vnd(R.remaining)}</div></div>
    </div>

    ${hasData && houses ? compareSection(houses, y) : ''}

    ${hasData ? `
    <section class="section" aria-labelledby="chart-title">
      <div class="section-head">
        <h2 class="section-title" id="chart-title">Thu chi từng tháng</h2>
        <span class="section-note">Bấm vào một tháng để xem từng khoản thu, chi.</span>
      </div>
      <div class="sheet pad"><div class="chart" data-chart></div></div>
      <div class="sheet scroll-x" style="margin-top:12px">
        <table class="table month-table">
          <caption class="sr-only">Bảng thu chi từng tháng năm ${y}. Bấm vào một tháng để xem từng khoản.</caption>
          <thead><tr><th>Tháng</th><th class="num narrow-only">Thu</th><th class="num wide-only">Tiền phòng đã thu</th><th class="num wide-only">Thu khác</th>
            <th class="num">Chi</th><th class="num">Còn lại</th><th class="num wide-only">Hoá đơn đã lập</th></tr></thead>
          <tbody>${shown.map((r) => `
            <tr data-href="#/bao-cao/${r.m}" tabindex="0">
              <td class="strong">${drill(`Tháng ${r.m.slice(5)}`)}</td>
              <td class="num narrow-only">${money(r.thu)}</td>
              <td class="num wide-only">${money(r.thuPhong)}</td>
              <td class="num wide-only">${money(r.thuKhac)}</td>
              <td class="num">${money(r.chi)}</td>
              <td class="num ${r.net < 0 ? 'due-text' : ''}">${money(r.net)}</td>
              <td class="num wide-only">${money(r.billed)}</td>
            </tr>`).join('')}</tbody>
          <tfoot><tr data-href="#/bao-cao/${y}" tabindex="0">
            <td>${drill('Cả năm')}</td><td class="num narrow-only">${money(T.thu)}</td><td class="num wide-only">${money(T.thuPhong)}</td><td class="num wide-only">${money(T.thuKhac)}</td>
            <td class="num">${money(T.chi)}</td><td class="num">${money(T.net)}</td><td class="num wide-only">${money(T.billed)}</td></tr></tfoot>
        </table>
      </div>
    </section>

    <section class="section" aria-labelledby="room-title">
      <div class="section-head"><h2 class="section-title" id="room-title">Doanh thu theo phòng</h2><span class="section-note">Theo hoá đơn các tháng trong năm ${y}</span></div>
      <div class="sheet scroll-x">
        ${roomRows.length ? `
          <table class="table">
            <thead><tr><th>Phòng</th><th class="num">Số hoá đơn</th><th class="num">Tiền phòng</th><th class="num">Tiền điện</th><th class="num">Tiền nước</th><th class="num">Dịch vụ, khác</th><th class="num">Tổng</th><th class="num">Đã thu</th><th class="num">Còn nợ</th></tr></thead>
            <tbody>${roomRows.map((r) => `
              <tr>
                <td class="strong">${esc(r.code)}</td>
                <td class="num">${r.n}</td>
                <td class="num">${money(r.rent)}</td>
                <td class="num">${money(r.elec)}</td>
                <td class="num">${money(r.water)}</td>
                <td class="num">${money(r.other)}</td>
                <td class="num strong">${money(r.total)}</td>
                <td class="num">${money(r.paid)}</td>
                <td class="num">${r.remaining ? `<span class="due-text">${money(r.remaining)}</span>` : ''}</td>
              </tr>`).join('')}</tbody>
            <tfoot><tr><td>Cộng</td><td class="num">${yearInvs.length}</td><td class="num">${money(R.rent)}</td><td class="num">${money(R.elec)}</td><td class="num">${money(R.water)}</td><td class="num">${money(R.other)}</td><td class="num">${money(R.total)}</td><td class="num">${money(R.paid)}</td><td class="num">${money(R.remaining)}</td></tr></tfoot>
          </table>` : emptyState(`Chưa có hoá đơn nào trong năm ${y}`)}
      </div>
    </section>

    <section class="section" aria-labelledby="cat-title">
      <div class="section-head"><h2 class="section-title" id="cat-title">Chi theo hạng mục</h2><span class="section-note">Tổng ${vnd(T.chi)}</span></div>
      <div class="sheet pad">
        ${catRows.length ? `<div class="hbar">${catRows.map(([name, amount]) => `
          <span>${esc(name)}</span>
          <span class="track"><span class="fill" style="display:block;width:${Math.max(0.5, (amount / catMax) * 100)}%"></span></span>
          <span class="tnum">${vnd(amount)}</span>`).join('')}</div>` : `<p class="muted">Chưa có khoản chi nào trong năm ${y}.</p>`}
      </div>
    </section>` : `<div class="sheet" style="margin-top:22px">${emptyState(`Chưa có số liệu năm ${y}`, 'Chọn năm khác ở góc trên, hoặc bấm "Khoản thu", "Khoản chi" để ghi.')}</div>`}`;

  bindYearPicker(el, (yy) => { view.year = yy; renderYear(el); });
  el.querySelector('[data-act=add-thu]').addEventListener('click', () => addTx('thu', y));
  el.querySelector('[data-act=export]')?.addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await downloadExcel(currentProp() && multi() ? currentProp().id : null); } catch (err) { showError(err); } finally { b.disabled = false; }
  });
  el.querySelector('[data-act=add-chi]').addEventListener('click', () => addTx('chi', y));
  el.querySelectorAll('[data-house]').forEach((b) => b.addEventListener('click', () => setScope(Number(b.dataset.house))));
  const cmpEl = el.querySelector('[data-compare-chart]');
  if (cmpEl && houses) {
    const list = houses.rows;
    barChart(cmpEl, {
      categories: list.map((x) => x.p.code),
      titles: list.map((x) => x.p.name),
      label: `Biểu đồ thu chi từng nhà năm ${y}`,
      series: [
        { name: 'Thu', cls: 'bar-thu', color: COLOR_THU, values: list.map((x) => x.thu) },
        { name: 'Chi', cls: 'bar-chi', color: COLOR_CHI, values: list.map((x) => x.chi) },
      ],
      extra: (i) => `<div class="t-row t-net"><span class="key"></span><b>${list[i].net < 0 ? '−' : ''}${vnd(Math.abs(list[i].net))}</b><span class="lbl">Lợi nhuận</span></div>`,
    });
  }
  const chartEl = el.querySelector('[data-chart]');
  if (chartEl) {
    barChart(chartEl, {
      categories: months.map((m) => `T${Number(m.slice(5))}`),
      short: months.map((m) => String(Number(m.slice(5)))),
      titles: months.map((m) => `Tháng ${m.slice(5)}/${y}`),
      label: `Biểu đồ thu chi từng tháng năm ${y}`,
      series: [
        { name: 'Thu', cls: 'bar-thu', color: COLOR_THU, values: rows.map((r) => r.thu) },
        { name: 'Chi', cls: 'bar-chi', color: COLOR_CHI, values: rows.map((r) => r.chi) },
      ],
      extra: (i) => `<div class="t-row t-net"><span class="key"></span><b>${rows[i].net < 0 ? '−' : ''}${vnd(Math.abs(rows[i].net))}</b><span class="lbl">Còn lại</span></div>`,
      onSelect: (i) => { location.hash = `#/bao-cao/${months[i]}`; },
      selectHint: 'Bấm để xem từng khoản',
    });
  }
}

function compareSection({ rows, shared }, y) {
  const T = ['thu', 'chi', 'net', 'billed', 'remaining'].reduce((o, k) => ({ ...o, [k]: sum(rows, (r) => r[k]) }), {});
  T.thu += shared.thu;
  T.chi += shared.chi;
  T.net += shared.thu - shared.chi;
  const signed = (n) => `<span class="${n < 0 ? 'due-text' : ''}">${n < 0 ? '−' : ''}${money(Math.abs(n))}</span>`;
  return `
    <section class="section" aria-labelledby="cmp-title">
      <div class="section-head">
        <h2 class="section-title" id="cmp-title">So sánh các nhà</h2>
        <span class="section-note">Năm ${y}. Bấm tên nhà để xem riêng nhà đó.</span>
      </div>
      <div class="sheet pad"><div class="chart" data-compare-chart></div></div>
      <div class="sheet scroll-x" style="margin-top:12px">
        <table class="table">
          <caption class="sr-only">Bảng so sánh thu chi các nhà năm ${y}</caption>
          <thead><tr><th>Nhà</th><th class="num">Đang thuê</th><th class="num">Tổng thu</th><th class="num">Tổng chi</th><th class="num">Lợi nhuận</th>
            <th class="num">Lợi nhuận mỗi phòng</th><th class="num">Hoá đơn đã lập</th><th class="num">Còn nợ</th></tr></thead>
          <tbody>${rows.map((x) => `
            <tr>
              <td class="strong">${houseButton(x.p)}</td>
              <td class="num">${x.occupied}/${x.rooms}</td>
              <td class="num">${money(x.thu)}</td>
              <td class="num">${money(x.chi)}</td>
              <td class="num strong">${signed(x.net)}</td>
              <td class="num">${x.rooms ? signed(Math.round(x.net / x.rooms)) : ''}</td>
              <td class="num">${money(x.billed)}</td>
              <td class="num">${x.remaining ? `<span class="due-text">${money(x.remaining)}</span>` : ''}</td>
            </tr>`).join('')}
            ${shared.thu || shared.chi ? `
            <tr>
              <td class="strong">Khoản chung các nhà</td><td class="num"></td>
              <td class="num">${money(shared.thu)}</td><td class="num">${money(shared.chi)}</td>
              <td class="num">${signed(shared.thu - shared.chi)}</td><td class="num"></td><td class="num"></td><td class="num"></td>
            </tr>` : ''}</tbody>
          <tfoot><tr><td>Tất cả</td><td class="num"></td><td class="num">${money(T.thu)}</td><td class="num">${money(T.chi)}</td>
            <td class="num">${signed(T.net)}</td><td class="num"></td><td class="num">${money(T.billed)}</td><td class="num">${money(T.remaining)}</td></tr></tfoot>
        </table>
      </div>
    </section>`;
}
