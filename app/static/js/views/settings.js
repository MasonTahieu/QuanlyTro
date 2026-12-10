// Cài đặt: các nhà trọ; cài đặt riêng từng nhà (thông tin, đơn giá, ngân hàng, hoá đơn);
// cài đặt chung (hạng mục, nhắc hạn, điện thoại, dữ liệu).
import { api } from '../api.js';
import { houseTag, pageHead } from '../common.js';
import { asciiNote, qrSvg, vietQrPayload } from '../qr.js';
import {
  S, activeProps, currentProp, fillTransferNote, hooks, houseName, isOwner, me, multi, refresh, setScope, store,
} from '../store.js';
import { choiceBox, confirmBox, copyText, handleSubmit, icon, modal, showError, toast } from '../ui.js';
import { bindMoneyInputs, currentPeriod, esc, money, noAccent, parseMoney } from '../util.js';

export const title = () => (isOwner() ? 'Cài đặt' : 'Tài khoản');

/** Nhà đang được sửa cài đặt riêng (chọn ở đầu mục "Cài đặt riêng của nhà"). */
const view = { pid: null, scope: undefined };

/** Mã BIN ngân hàng theo chuẩn VietQR (NAPAS). */
export const BANKS = [
  ['970422', 'MB Bank (Quân Đội)'],
  ['970436', 'Vietcombank'],
  ['970415', 'VietinBank'],
  ['970418', 'BIDV'],
  ['970405', 'Agribank'],
  ['970407', 'Techcombank'],
  ['970416', 'ACB'],
  ['970432', 'VPBank'],
  ['970423', 'TPBank'],
  ['970403', 'Sacombank'],
  ['970441', 'VIB'],
  ['970443', 'SHB'],
  ['970437', 'HDBank'],
  ['970448', 'OCB'],
  ['970426', 'MSB (Hàng Hải)'],
  ['970440', 'SeABank'],
  ['970431', 'Eximbank'],
  ['970449', 'LPBank (Lộc Phát)'],
  ['970428', 'Nam A Bank'],
  ['970409', 'Bac A Bank'],
  ['970425', 'ABBANK'],
  ['970427', 'VietABank'],
  ['970412', 'PVcomBank'],
  ['970419', 'NCB'],
  ['970452', 'KienlongBank'],
  ['970438', 'BaoViet Bank'],
  ['970454', 'Bản Việt (BVBank)'],
  ['970433', 'Vietbank'],
  ['970430', 'PGBank'],
  ['970400', 'Saigonbank'],
  ['970429', 'SCB'],
  ['970424', 'Shinhan Bank'],
  ['546034', 'Cake by VPBank'],
];

const ROUNDING = [
  ['none', 'Không làm tròn'],
  ['down1000', 'Làm tròn xuống đến nghìn đồng'],
  ['nearest1000', 'Làm tròn đến nghìn đồng gần nhất'],
  ['up1000', 'Làm tròn lên đến nghìn đồng'],
];

/** Lưu cài đặt chung mà không vẽ lại cả trang (giữ nguyên các ô đang sửa ở thẻ khác). */
async function save(patch) {
  await api.put('/api/settings', patch);
  await store.load();
  hooks.chrome();
  toast('Đã lưu cài đặt.');
}

/** Lưu cài đặt riêng của nhà đang sửa. */
async function saveHouse(patch, message = 'Đã lưu cài đặt.') {
  await api.put(`/api/properties/${view.pid}`, patch);
  await store.load();
  hooks.chrome();
  toast(message);
}

function editingProp() {
  const d = S();
  if (view.scope !== d.scope) {
    // Vừa đổi nhà đang xem: sửa cài đặt của nhà đó.
    view.scope = d.scope;
    if (currentProp()) view.pid = currentProp().id;
  }
  return d.propertyById.get(view.pid) || currentProp() || activeProps()[0] || d.properties[0];
}

export function render(el) {
  if (!isOwner()) { renderAccount(el); return; }
  const d = S();
  const p = editingProp();
  view.pid = p.id;
  const st = p.settings;
  const local = d.meta.local;
  const many = multi();
  el.innerHTML = `
    ${pageHead({ title: 'Cài đặt', sub: 'Các nhà trọ, người quản lý, đơn giá, tài khoản nhận tiền, mẫu hoá đơn và dữ liệu của app' })}
    ${housesCard()}
    ${usersCard()}

    <section class="section" id="house-settings" aria-labelledby="hs-title">
      <div class="section-head">
        <h2 class="section-title" id="hs-title">${many ? 'Cài đặt riêng của nhà' : 'Thông tin nhà và đơn giá'}</h2>
        ${many ? `
          <select class="input house-pick" data-pick-house aria-label="Chọn nhà để sửa cài đặt">
            ${d.properties.map((h) => `<option value="${h.id}" ${h.id === p.id ? 'selected' : ''}>${esc(h.name)} (${esc(h.code)})${h.active ? '' : ', đã ngừng dùng'}</option>`).join('')}
          </select>` : ''}
      </div>
      <div class="settings-grid">
        <div class="settings-col">
          ${propertyCard(p)}
          ${pricesCard(st.prices || {}, st.services || [])}
        </div>
        <div class="settings-col">
          ${bankCard(st.bank || {})}
          ${invoiceCard(st.invoice || {}, p)}
        </div>
      </div>
    </section>

    <section class="section" aria-labelledby="gs-title">
      <div class="section-head"><h2 class="section-title" id="gs-title">${many ? 'Cài đặt chung cho mọi nhà' : 'Cài đặt chung'}</h2></div>
      <div class="settings-grid">
        <div class="settings-col">
          ${categoriesCard(d.settings.categories || [])}
          ${alertsCard(d.settings.alerts || {})}
        </div>
        <div class="settings-col">
          ${remoteCard(d.settings.remote || {}, local)}
          ${dataCard(d.meta, local)}
        </div>
      </div>
    </section>`;
  bindHouses(el);
  bindUsers(el);
  el.querySelector('[data-pick-house]')?.addEventListener('change', (e) => {
    view.pid = Number(e.target.value);
    render(el);
    el.querySelector('[data-pick-house]')?.focus();
  });
  bindProperty(el, p);
  bindPrices(el);
  bindInvoice(el, p);
  bindAlerts(el);
  bindBank(el);
  bindCategories(el);
  bindRemote(el, local);
  bindData(el, local, p);
}

// ---------------------------------------------------------------------------
// Các nhà trọ
// ---------------------------------------------------------------------------
const GENERIC_WORDS = new Set(['nha', 'tro', 'homes', 'home', 'house', 'phong', 'can', 'ho', 'khu', 'cua', 'toi', 'so', 'hkd', 'kinh', 'doanh']);

/** Gợi ý mã nhà từ tên, giống cách máy chủ đặt: "Hoa Mai Homes" -> HM, "Nhà 2" -> N2. */
export function suggestHouseCode(name, taken = []) {
  const words = noAccent(name).toLowerCase().match(/[a-z0-9]+/g) || [];
  const core = words.filter((w) => !GENERIC_WORDS.has(w));
  let base;
  if (!core.length) base = 'N';
  else if (core.length === 1) base = /^\d+$/.test(core[0]) ? core[0] : core[0].slice(0, 3);
  else base = core.slice(0, 3).map((w) => w[0]).join('');
  base = base.toUpperCase().slice(0, 5);
  if (/^\d+$/.test(base)) base = `N${base}`;
  const used = new Set(taken.map((x) => String(x).toUpperCase()));
  if (base === 'N' || used.has(base)) {
    const m = /^(.*?)(\d+)$/.exec(base);
    const prefix = m ? m[1] : base;
    let n = m ? Number(m[2]) + 1 : base === 'N' ? 1 : 2;
    while (used.has(`${prefix}${n}`)) n += 1;
    base = `${prefix}${n}`;
  }
  return base.slice(0, 6);
}

function housesCard() {
  const d = S();
  const rows = d.properties.map((h) => {
    const rooms = d.all.rooms.filter((r) => r.property_id === h.id);
    const occupied = rooms.filter((r) => r.status === 'occupied').length;
    const used = rooms.length || d.all.transactions.some((x) => x.property_id === h.id);
    return `
      <tr>
        <td class="strong"><span class="room-code">${houseTag(h)}${esc(h.name)}</span>${h.address ? `<span class="sub">${esc(h.address)}</span>` : ''}</td>
        <td data-label="Phòng">${rooms.length ? `${rooms.length} phòng, ${occupied} đang thuê` : '<span class="faint">Chưa có phòng</span>'}</td>
        <td data-label="Trạng thái">${h.active ? '<span class="chip pen">Đang dùng</span>' : '<span class="chip muted">Đã ngừng dùng</span>'}</td>
        <td class="act">
          <button type="button" class="btn sm" data-edit-house="${h.id}">${icon('edit')}Sửa cài đặt</button>
          ${d.properties.length > 1 ? `<a class="btn sm ghost icon" href="/api/export.xlsx?property_id=${h.id}" download aria-label="Xuất Excel ${esc(houseName(h))}" title="Xuất Excel riêng nhà này">${icon('download')}</a>` : ''}
          ${d.properties.length > 1 ? `<button type="button" class="btn sm ghost" data-toggle-house="${h.id}">${h.active ? 'Ngừng dùng' : 'Dùng lại'}</button>` : ''}
          ${!used && d.properties.length > 1 ? `<button type="button" class="btn sm ghost icon danger" data-del-house="${h.id}" aria-label="Xoá ${esc(houseName(h))}">${icon('trash')}</button>` : ''}
        </td>
      </tr>`;
  }).join('');
  return `
    <section class="settings-card flush" data-card="houses" aria-labelledby="houses-title">
      <div class="card-head">
        <div>
          <h2 id="houses-title">Các nhà trọ</h2>
          <p class="desc">Mỗi nhà có đơn giá, phí dịch vụ, tài khoản nhận tiền và mẫu hoá đơn riêng. Đổi nhà đang xem ở góc trên bên trái.</p>
        </div>
        <button type="button" class="btn primary" data-act="add-house">${icon('plus')}Thêm nhà</button>
      </div>
      <table class="table responsive">
        <thead><tr><th>Nhà</th><th>Phòng</th><th>Trạng thái</th><th class="act"><span class="sr-only">Thao tác</span></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </section>`;
}

function bindHouses(el) {
  const card = el.querySelector('[data-card=houses]');
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = S();
    try {
      if (b.dataset.act === 'add-house') openHouseForm();
      else if (b.dataset.editHouse) {
        view.pid = Number(b.dataset.editHouse);
        render(el);
        el.querySelector('#house-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (b.dataset.toggleHouse) {
        const h = d.propertyById.get(Number(b.dataset.toggleHouse));
        if (h.active) {
          // Báo ngay những trường hợp không ngừng dùng được, khỏi hỏi xác nhận rồi mới báo lỗi.
          const living = d.all.tenants.filter((t) => t.status === 'active' && d.roomById.get(t.room_id)?.property_id === h.id).length;
          if (living) {
            toast(`${houseName(h, { cap: true })} còn ${living} người đang thuê. Hãy trả phòng cho họ trước khi ngừng dùng nhà.`, 'error');
            return;
          }
          if (activeProps().length <= 1) {
            toast('Cần ít nhất một nhà đang dùng.', 'error');
            return;
          }
          const ok = await confirmBox({
            title: `Ngừng dùng ${esc(houseName(h))}?`,
            message: 'Nhà sẽ không còn hiện trong các danh sách chọn nhà và không tính vào mục "Tất cả nhà". Dữ liệu cũ vẫn được giữ, bạn có thể bấm "Dùng lại" bất cứ lúc nào.',
            ok: 'Ngừng dùng',
          });
          if (!ok) return;
        }
        await api.put(`/api/properties/${h.id}`, { active: !h.active });
        await refresh();
        toast(h.active ? `Đã ngừng dùng ${houseName(h)}.` : `Đã dùng lại ${houseName(h)}.`);
      } else if (b.dataset.delHouse) {
        const h = d.propertyById.get(Number(b.dataset.delHouse));
        const ok = await confirmBox({ title: `Xoá ${esc(houseName(h))}?`, message: 'Nhà này chưa có phòng hay khoản thu chi nào. Cài đặt của nhà sẽ bị xoá.', ok: 'Xoá nhà', danger: true });
        if (!ok) return;
        await api.del(`/api/properties/${h.id}`);
        if (view.pid === h.id) view.pid = null;
        await refresh();
        toast(`Đã xoá ${houseName(h)}.`);
      }
    } catch (err) { showError(err); }
  });
}

// ---------------------------------------------------------------------------
// Người quản lý
// ---------------------------------------------------------------------------
/** "2026-12-10 14:05:00" -> "10/12/2026 lúc 14:05". */
function fmtDateTime(s) {
  if (!s) return '';
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} lúc ${s.slice(11, 16)}`;
}

/** Người quản lý đã ghi gì chưa (đã ghi thì chỉ khoá được, không xoá). */
function userHasHistory(userId) {
  const d = S();
  return d.all.payments.some((x) => x.created_by === userId)
    || d.all.invoices.some((x) => x.created_by === userId)
    || d.all.transactions.some((x) => x.created_by === userId)
    || (d.handovers || []).some((h) => h.user_id === userId);
}

function usersCard() {
  const d = S();
  const users = d.users || [];
  const remoteOn = d.meta.server_mode || d.settings.remote?.enabled;
  const rows = users.map((u) => {
    const hs = u.property_ids.map((id) => d.propertyById.get(id)).filter(Boolean);
    return `
      <tr class="${u.active ? '' : 'is-off'}">
        <td class="strong">${esc(u.name)}<span class="sub">Tên đăng nhập: ${esc(u.username)}${u.phone ? `, ${esc(u.phone)}` : ''}</span></td>
        <td data-label="Nhà được giao">${hs.length ? hs.map((h) => `<span class="user-house">${multi() ? houseTag(h) : ''}${esc(h.name)}</span>`).join('') : '<span class="faint">Chưa giao nhà nào</span>'}</td>
        <td data-label="Đăng nhập gần nhất">${u.active
    ? (u.last_login ? esc(fmtDateTime(u.last_login)) : '<span class="faint">Chưa đăng nhập</span>')
    : `<span class="chip muted">${icon('lock')}Đã khoá</span>`}</td>
        <td class="act">
          <button type="button" class="btn sm" data-edit-user="${u.id}">${icon('edit')}Sửa</button>
          <button type="button" class="btn sm ghost" data-toggle-user="${u.id}">${u.active ? 'Khoá' : 'Mở khoá'}</button>
          ${userHasHistory(u.id) ? '' : `<button type="button" class="btn sm ghost icon danger" data-del-user="${u.id}" aria-label="Xoá tài khoản của ${esc(u.name)}">${icon('trash')}</button>`}
        </td>
      </tr>`;
  }).join('');
  return `
    <section class="settings-card flush" data-card="users" aria-labelledby="users-title">
      <div class="card-head">
        <div>
          <h2 id="users-title">Người quản lý</h2>
          <p class="desc">Tài khoản riêng cho người trông nhà. Họ chỉ thấy các nhà được giao, được thêm người thuê, lập hoá đơn, thu tiền và ghi khoản chi; không xoá được gì và không đổi được cài đặt. Mọi việc họ làm được ghi vào Nhật ký.</p>
        </div>
        <button type="button" class="btn" data-act="add-user">${icon('plus')}Thêm người quản lý</button>
      </div>
      ${users.length ? `
        <table class="table responsive">
          <thead><tr><th>Người quản lý</th><th>Nhà được giao</th><th>Đăng nhập gần nhất</th><th class="act"><span class="sr-only">Thao tác</span></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>` : '<p class="card-empty">Chưa có người quản lý nào. Bạn vẫn dùng app một mình như bình thường.</p>'}
      ${users.length && !remoteOn ? `<p class="card-note">${icon('info')}<span>Người quản lý đăng nhập trên điện thoại của họ, nên cần bật "Cho phép mở từ điện thoại" trong mục Mở app trên điện thoại bên dưới.</span></p>` : ''}
    </section>`;
}

function bindUsers(el) {
  const card = el.querySelector('[data-card=users]');
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = S();
    const find = (id) => (d.users || []).find((u) => u.id === Number(id));
    try {
      if (b.dataset.act === 'add-user') openUserForm();
      else if (b.dataset.editUser) openUserForm(find(b.dataset.editUser));
      else if (b.dataset.toggleUser) {
        const u = find(b.dataset.toggleUser);
        if (u.active) {
          const ok = await confirmBox({
            title: `Khoá tài khoản của ${esc(u.name)}?`,
            message: `${esc(u.name)} sẽ bị đăng xuất khỏi mọi thiết bị và không đăng nhập được nữa cho đến khi bạn mở khoá. Những gì người này đã ghi vẫn được giữ.`,
            ok: 'Khoá tài khoản', danger: true,
          });
          if (!ok) return;
        }
        await api.put(`/api/users/${u.id}`, { active: !u.active });
        await refresh();
        toast(u.active ? `Đã khoá tài khoản của ${u.name}.` : `Đã mở khoá tài khoản của ${u.name}.`);
      } else if (b.dataset.delUser) {
        const u = find(b.dataset.delUser);
        const ok = await confirmBox({
          title: `Xoá tài khoản của ${esc(u.name)}?`,
          message: 'Người này chưa thu tiền hay ghi sổ lần nào. Tài khoản sẽ bị xoá hẳn.',
          ok: 'Xoá tài khoản', danger: true,
        });
        if (!ok) return;
        await api.del(`/api/users/${u.id}`);
        await refresh();
        toast(`Đã xoá tài khoản của ${u.name}.`);
      }
    } catch (err) { showError(err); }
  });
}

/** Mật khẩu ngẫu nhiên dễ đọc (bỏ các chữ dễ nhầm như l, 1, o, 0), dạng "k7mp-2qax". */
function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const s = [...bytes].map((n) => chars[n % chars.length]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** Gợi ý tên đăng nhập từ tên: "Nguyễn Văn An" -> "an.nguyen". */
function suggestUsername(name) {
  const words = noAccent(name).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return '';
  const u = words.length > 1 ? `${words[words.length - 1]}.${words[0]}` : words[0];
  return u.slice(0, 30);
}

function openUserForm(u = null) {
  const d = S();
  const houses = d.properties.filter((h) => h.active || u?.property_ids.includes(h.id));
  const chosen = new Set(u ? u.property_ids : (currentProp() ? [currentProp().id] : houses.length === 1 ? [houses[0].id] : []));
  const m = modal({
    title: u ? `Sửa tài khoản của ${u.name}` : 'Thêm người quản lý',
    body: `
      <form id="user-form" novalidate autocomplete="off">
        <div class="form-grid">
          <div class="field"><label for="u-name" class="req">Tên người quản lý</label>
            <input id="u-name" name="name" class="input" maxlength="100" value="${esc(u?.name || '')}" placeholder="VD: Nguyễn Văn An"></div>
          <div class="field"><label for="u-phone">Số điện thoại</label>
            <input id="u-phone" name="phone" type="tel" class="input" maxlength="30" value="${esc(u?.phone || '')}"></div>
          <div class="field"><label for="u-username" class="req">Tên đăng nhập</label>
            <input id="u-username" name="username" class="input" maxlength="30" autocapitalize="none" spellcheck="false" value="${esc(u?.username || '')}">
            <span class="hint">Chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.</span></div>
          <div class="field"><label for="u-pass" class="${u ? '' : 'req'}">${u ? 'Mật khẩu mới' : 'Mật khẩu'}</label>
            <div class="pass-row">
              <input id="u-pass" name="password" class="input" maxlength="100" autocomplete="new-password" spellcheck="false" ${u ? 'placeholder="Để trống nếu giữ nguyên"' : ''}>
              <button type="button" class="btn sm" data-act="gen">Tạo ngẫu nhiên</button>
            </div>
            <span class="hint">Ít nhất 6 ký tự.${u ? ' Đặt mật khẩu mới sẽ đăng xuất người này khỏi mọi thiết bị.' : ''}</span></div>
          <fieldset class="field full plain">
            <legend class="req">Nhà được giao</legend>
            <div class="check-list">${houses.map((h) => `
              <label class="check"><input type="checkbox" name="houses" value="${h.id}" ${chosen.has(h.id) ? 'checked' : ''}>
                <span>${esc(h.name)}${multi() ? ` <span class="faint">(${esc(h.code)})</span>` : ''}</span></label>`).join('')}</div>
            <span class="hint">Người quản lý chỉ thấy và làm việc với phòng, người thuê, hoá đơn, thu chi của các nhà này.</span>
          </fieldset>
        </div>
        <p class="form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn" data-close>Huỷ</button>
           <button type="submit" form="user-form" class="btn primary">${u ? 'Lưu thay đổi' : 'Tạo tài khoản'}</button>`,
  });
  const form = m.el.querySelector('form');
  let userTouched = Boolean(u);
  form.username.addEventListener('input', () => { userTouched = true; });
  form.name.addEventListener('input', () => {
    if (!userTouched) form.username.value = suggestUsername(form.name.value);
  });
  m.el.querySelector('[data-act=gen]').addEventListener('click', () => {
    form.password.value = randomPassword();
    form.password.focus();
    form.password.select();
  });
  handleSubmit(form, m.el.querySelector('[type=submit]'), async () => {
    const name = form.name.value.trim();
    if (!name) throw new Error('Vui lòng nhập tên người quản lý.');
    const username = form.username.value.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('Tên đăng nhập gồm 3 đến 30 ký tự: chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.');
    const password = form.password.value;
    if (!u && !password) throw new Error('Vui lòng đặt mật khẩu, hoặc bấm "Tạo ngẫu nhiên".');
    if (password && password.length < 6) throw new Error('Mật khẩu phải có ít nhất 6 ký tự.');
    const propertyIds = [...form.querySelectorAll('input[name=houses]:checked')].map((x) => Number(x.value));
    if (!propertyIds.length) throw new Error('Vui lòng chọn ít nhất một nhà giao cho người này quản lý.');
    const body = { name, username, phone: form.phone.value.trim(), property_ids: propertyIds, ...(password ? { password } : {}) };
    if (u) await api.put(`/api/users/${u.id}`, body);
    else await api.post('/api/users', body);
    m.close();
    await refresh();
    if (password) showLoginInfo(name, username, password, Boolean(u));
    else toast(`Đã lưu tài khoản của ${name}.`);
  });
}

/** Sau khi tạo tài khoản / đặt mật khẩu mới: hiện thông tin để gửi cho người quản lý. */
function showLoginInfo(name, username, password, reset) {
  const text = `Tên đăng nhập: ${username}\nMật khẩu: ${password}`;
  const m = modal({
    title: reset ? `Mật khẩu mới của ${name}` : `Đã tạo tài khoản cho ${name}`,
    size: 'narrow',
    body: `
      <p class="muted">Gửi thông tin này cho ${esc(name)}. Mật khẩu chỉ hiện một lần, app không lưu lại dạng đọc được.</p>
      <dl class="kv login-info"><dt>Tên đăng nhập</dt><dd>${esc(username)}</dd><dt>Mật khẩu</dt><dd>${esc(password)}</dd></dl>
      <p class="hint">Trên điện thoại, mở địa chỉ app (xem mục "Mở app trên điện thoại"), chọn "Người quản lý" rồi đăng nhập. Người quản lý tự đổi mật khẩu được trong mục Tài khoản.</p>`,
    foot: `<button type="button" class="btn" data-act="copy">${icon('copy')}Sao chép</button>
           <button type="button" class="btn primary" data-close>Xong</button>`,
  });
  m.el.querySelector('[data-act=copy]').addEventListener('click', async () => {
    try {
      await copyText(text);
      toast('Đã sao chép thông tin đăng nhập.');
    } catch (err) { showError(err); }
  });
}

// ---------------------------------------------------------------------------
// Trang "Tài khoản" của người quản lý
// ---------------------------------------------------------------------------
function renderAccount(el) {
  const d = S();
  const u = me();
  const hs = (u.property_ids || []).map((id) => d.propertyById.get(id)).filter(Boolean);
  el.innerHTML = `
    ${pageHead({ title: 'Tài khoản', sub: 'Thông tin đăng nhập và mật khẩu của bạn' })}
    <div class="settings-grid">
      <div class="settings-col">
        <section class="settings-card" data-card="me">
          <h2>${esc(u.name)}</h2>
          <dl class="kv account-kv">
            <dt>Tên đăng nhập</dt><dd>${esc(u.username || '')}</dd>
            <dt>Nhà được giao</dt><dd>${hs.map((h) => esc(h.name)).join('<br>') || '—'}</dd>
          </dl>
          <p class="desc" style="margin-top:14px">Bạn được thêm người thuê, ghi điện nước, lập và sửa hoá đơn, thu tiền và ghi khoản chi cho các nhà này. Việc xoá, thêm phòng và đổi cài đặt do chủ nhà làm.</p>
          <div class="actions"><button type="button" class="btn" data-act="logout-me">${icon('exit')}Đăng xuất</button></div>
        </section>
      </div>
      <div class="settings-col">
        <form class="settings-card" data-card="password" novalidate>
          <h2>Đổi mật khẩu</h2>
          <p class="desc">Nếu quên mật khẩu hiện tại, hãy nhờ chủ nhà đặt lại.</p>
          <input type="text" name="username" value="${esc(u.username || '')}" autocomplete="username" hidden>
          <div class="field"><label for="p-cur" class="req">Mật khẩu hiện tại</label>
            <input id="p-cur" name="current" type="password" class="input" autocomplete="current-password" maxlength="100"></div>
          <div class="field" style="margin-top:12px"><label for="p-new" class="req">Mật khẩu mới</label>
            <input id="p-new" name="password" type="password" class="input" autocomplete="new-password" maxlength="100">
            <span class="hint">Ít nhất 6 ký tự. Các thiết bị khác đang đăng nhập sẽ bị đăng xuất.</span></div>
          <div class="field" style="margin-top:12px"><label for="p-again" class="req">Nhập lại mật khẩu mới</label>
            <input id="p-again" name="again" type="password" class="input" autocomplete="new-password" maxlength="100"></div>
          <p class="form-error"></p>
          <div class="actions"><button type="submit" class="btn primary">Đổi mật khẩu</button></div>
        </form>
      </div>
    </div>`;
  el.querySelector('[data-act=logout-me]').addEventListener('click', async () => {
    try { await api.post('/api/logout'); } catch { /* bỏ qua */ }
    location.reload();
  });
  const form = el.querySelector('[data-card=password]');
  handleSubmit(form, form.querySelector('[type=submit]'), async () => {
    if (!form.current.value) throw new Error('Vui lòng nhập mật khẩu hiện tại.');
    if (form.password.value.length < 6) throw new Error('Mật khẩu mới phải có ít nhất 6 ký tự.');
    if (form.password.value !== form.again.value) throw new Error('Hai lần nhập mật khẩu mới không giống nhau.');
    await api.put('/api/me/password', { current: form.current.value, password: form.password.value });
    form.reset();
    toast('Đã đổi mật khẩu.');
  });
}

function openHouseForm() {
  const d = S();
  const taken = d.properties.map((h) => h.code);
  const source = currentProp() || activeProps()[0];
  const m = modal({
    title: 'Thêm nhà',
    body: `
      <form id="house-form" novalidate>
        <div class="form-grid">
          <div class="field full"><label for="h-name" class="req">Tên nhà</label>
            <input id="h-name" name="name" class="input" maxlength="100" placeholder="VD: Nhà Cầu Giấy" autocomplete="off"></div>
          <div class="field"><label for="h-code" class="req">Mã nhà</label>
            <input id="h-code" name="code" class="input" maxlength="6" autocomplete="off" style="text-transform:uppercase">
            <span class="hint">1 đến 6 chữ cái hoặc số. Ghi kèm mã phòng khi xem nhiều nhà và trong nội dung chuyển khoản.</span></div>
          <div class="field"><label for="h-phone">Số điện thoại</label>
            <input id="h-phone" name="phone" type="tel" class="input" maxlength="30"></div>
          <div class="field full"><label for="h-addr">Địa chỉ</label>
            <input id="h-addr" name="address" class="input" maxlength="200"></div>
          <div class="field full"><label for="h-copy">Đơn giá, phí dịch vụ, tài khoản nhận tiền và mẫu hoá đơn</label>
            <select id="h-copy" name="copy_from" class="input">
              ${d.properties.map((h) => `<option value="${h.id}" ${h.id === source?.id ? 'selected' : ''}>Chép từ ${esc(houseName(h))}</option>`).join('')}
              <option value="0">Để trống, tự nhập sau</option>
            </select>
            <span class="hint">Sửa lại được trong mục "Cài đặt riêng của nhà" sau khi thêm.</span></div>
        </div>
        <p class="form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn" data-close>Huỷ</button>
           <button type="submit" form="house-form" class="btn primary">Thêm nhà</button>`,
  });
  const form = m.el.querySelector('form');
  let codeTouched = false;
  form.code.addEventListener('input', () => { codeTouched = true; });
  form.name.addEventListener('input', () => {
    if (!codeTouched) form.code.value = form.name.value.trim() ? suggestHouseCode(form.name.value, taken) : '';
  });
  handleSubmit(form, m.el.querySelector('[type=submit]'), async () => {
    const name = form.name.value.trim();
    if (!name) throw new Error('Vui lòng nhập tên nhà.');
    const code = noAccent(form.code.value).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (code && code.length > 6) throw new Error('Mã nhà tối đa 6 ký tự.');
    const res = await api.post('/api/properties', {
      name, code, address: form.address.value.trim(), phone: form.phone.value.trim(),
      copy_from: Number(form.copy_from.value),
    });
    m.close();
    view.pid = res.id;
    await store.load();
    setScope(res.id);
    toast(`Đã thêm ${houseName({ name })} (mã ${res.code}). Vào mục Phòng để thêm phòng cho nhà này.`);
  });
}

// ---------------------------------------------------------------------------
function propertyCard(p) {
  return `
    <form class="settings-card" data-card="property" novalidate>
      <h2>Thông tin nhà trọ</h2>
      <p class="desc">In ở đầu mỗi hoá đơn của nhà này.</p>
      <div class="form-grid">
        <div class="field"><label for="s-pname" class="req">Tên nhà trọ</label><input id="s-pname" name="name" class="input" maxlength="100" value="${esc(p.name)}"></div>
        <div class="field"><label for="s-pcode" class="req">Mã nhà</label><input id="s-pcode" name="code" class="input" maxlength="6" style="text-transform:uppercase" value="${esc(p.code)}">
          <span class="hint">Dùng trong nội dung chuyển khoản, VD ${esc(p.code)} P01 T${esc(currentPeriod().slice(5, 7))}.</span></div>
        <div class="field full"><label for="s-paddr">Địa chỉ</label><input id="s-paddr" name="address" class="input" maxlength="200" value="${esc(p.address)}"></div>
        <div class="field"><label for="s-pphone">Số điện thoại</label><input id="s-pphone" name="phone" type="tel" class="input" maxlength="30" value="${esc(p.phone)}"></div>
        <div class="field"><label for="s-powner">Chủ nhà</label><input id="s-powner" name="owner" class="input" maxlength="100" value="${esc(p.owner)}"></div>
      </div>
      <p class="form-error"></p>
      <div class="actions"><button type="submit" class="btn primary">Lưu</button></div>
    </form>`;
}

function bindProperty(el, p) {
  const form = el.querySelector('[data-card=property]');
  handleSubmit(form, form.querySelector('[type=submit]'), async () => {
    const name = form.elements.name.value.trim();
    if (!name) throw new Error('Vui lòng nhập tên nhà trọ.');
    const code = noAccent(form.elements.code.value).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!code || code.length > 6) throw new Error('Mã nhà gồm 1 đến 6 chữ cái không dấu hoặc chữ số.');
    await saveHouse({
      name,
      code,
      address: form.elements.address.value.trim(),
      phone: form.elements.phone.value.trim(),
      owner: form.elements.owner.value.trim(),
      note: p.note || '',
    });
    form.elements.code.value = code;
  });
}

// ---------------------------------------------------------------------------
function svcRow(s = { id: '', name: '', price: '', per: 'room' }) {
  return `
    <div class="svc-row" data-svc data-id="${esc(s.id)}">
      <input class="input" data-k="name" maxlength="50" value="${esc(s.name)}" placeholder="Tên phí (VD: Gửi xe)" aria-label="Tên phí">
      <div class="input-wrap"><input class="input num" data-k="price" data-money value="${s.price === '' ? '' : money(s.price)}" aria-label="Số tiền"><span class="suffix">đ</span></div>
      <select class="input" data-k="per" aria-label="Tính theo">
        <option value="room" ${s.per !== 'person' ? 'selected' : ''}>mỗi phòng</option>
        <option value="person" ${s.per === 'person' ? 'selected' : ''}>mỗi người</option>
      </select>
      <button type="button" class="btn ghost icon" data-remove-svc aria-label="Bỏ phí này">${icon('x')}</button>
    </div>`;
}

function pricesCard(prices, services) {
  return `
    <form class="settings-card" data-card="prices" novalidate>
      <h2>Đơn giá điện nước và phí dịch vụ</h2>
      <p class="desc">Dùng cho hoá đơn lập mới của nhà này. Hoá đơn đã lập giữ nguyên giá lúc lập.</p>
      <div class="form-grid">
        <div class="field"><label for="s-elec">Giá điện (đ/kWh)</label><input id="s-elec" name="electricity" class="input num" data-money value="${money(prices.electricity)}"></div>
        <div class="field"><label for="s-water">Giá nước (đ/m³)</label><input id="s-water" name="water" class="input num" data-money value="${money(prices.water)}"></div>
      </div>
      <div class="fieldset-title" style="margin:20px 0 10px">Phí dịch vụ hằng tháng</div>
      <div data-svcs>${services.map(svcRow).join('')}</div>
      <button type="button" class="btn sm" data-add-svc>${icon('plus')}Thêm phí</button>
      <p class="form-error"></p>
      <div class="actions"><button type="submit" class="btn primary">Lưu</button></div>
    </form>`;
}

function bindPrices(el) {
  const form = el.querySelector('[data-card=prices]');
  const box = form.querySelector('[data-svcs]');
  bindMoneyInputs(form);
  form.addEventListener('click', (e) => {
    if (e.target.closest('[data-add-svc]')) {
      box.insertAdjacentHTML('beforeend', svcRow());
      bindMoneyInputs(box);
      box.lastElementChild.querySelector('input').focus();
    }
    const rm = e.target.closest('[data-remove-svc]');
    if (rm) rm.closest('[data-svc]').remove();
  });
  handleSubmit(form, form.querySelector('[type=submit]'), async () => {
    const services = [...box.querySelectorAll('[data-svc]')].map((row) => ({
      id: row.dataset.id,
      name: row.querySelector('[data-k=name]').value.trim(),
      price: parseMoney(row.querySelector('[data-k=price]').value) || 0,
      per: row.querySelector('[data-k=per]').value,
    })).filter((s) => s.name);
    await saveHouse({
      prices: { electricity: parseMoney(form.electricity.value) || 0, water: parseMoney(form.water.value) || 0 },
      services,
    });
  });
}

// ---------------------------------------------------------------------------
function invoiceCard(inv, p) {
  return `
    <form class="settings-card" data-card="invoice" novalidate>
      <h2>Hoá đơn</h2>
      <p class="desc">Cách tính tổng tiền và nội dung in trên hoá đơn.</p>
      <div class="form-grid">
        <div class="field full"><label for="s-round">Làm tròn tổng tiền</label>
          <select id="s-round" name="rounding" class="input">${ROUNDING.map(([v, l]) => `<option value="${v}" ${v === (inv.rounding || 'none') ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field full"><label for="s-note">Nội dung chuyển khoản</label>
          <input id="s-note" name="transfer_note" class="input" maxlength="60" value="${esc(inv.transfer_note || '{nha} {phong} T{thang}')}">
          <span class="hint">Dùng {nha} (mã nhà ${esc(p.code)}), {phong}, {thang}, {nam}, {ten}. Ví dụ: <b data-out="note-preview"></b></span></div>
        <label class="check full"><input type="checkbox" name="show_qr" ${inv.show_qr !== false ? 'checked' : ''}><span>In mã QR chuyển khoản trên hoá đơn</span></label>
        <div class="field full"><label for="s-footer">Lời nhắn cuối hoá đơn</label>
          <textarea id="s-footer" name="footer" class="input" rows="2" maxlength="500">${esc(inv.footer || '')}</textarea></div>
      </div>
      <p class="form-error"></p>
      <div class="actions"><button type="submit" class="btn primary">Lưu</button></div>
    </form>`;
}

function bindInvoice(el, p) {
  const form = el.querySelector('[data-card=invoice]');
  const preview = () => {
    const code = S().all.rooms.find((r) => r.property_id === p.id)?.code || 'P01';
    const text = fillTransferNote(form.transfer_note.value, {
      house: p.code, roomCode: code, period: currentPeriod(), tenantName: 'Nguyen Van A',
    });
    form.querySelector('[data-out=note-preview]').textContent = asciiNote(text);
  };
  form.transfer_note.addEventListener('input', preview);
  preview();
  handleSubmit(form, form.querySelector('[type=submit]'), async () => {
    await saveHouse({ invoice: {
      rounding: form.rounding.value,
      transfer_note: form.transfer_note.value.trim(),
      show_qr: form.show_qr.checked,
      footer: form.footer.value.trim(),
    } });
  });
}

// ---------------------------------------------------------------------------
function alertsCard(a) {
  return `
    <form class="settings-card" data-card="alerts" novalidate>
      <h2>Nhắc hạn hợp đồng</h2>
      <p class="desc">Báo ở trang Tổng quan khi hợp đồng sắp hết hạn.</p>
      <div class="field"><label for="s-days">Báo trước bao nhiêu ngày</label>
        <input id="s-days" name="contract_days" type="number" min="1" max="365" class="input num" style="max-width:140px" value="${a.contract_days || 30}"></div>
      <p class="form-error"></p>
      <div class="actions"><button type="submit" class="btn primary">Lưu</button></div>
    </form>`;
}

function bindAlerts(el) {
  const form = el.querySelector('[data-card=alerts]');
  handleSubmit(form, form.querySelector('[type=submit]'), async () => {
    const days = Number(form.contract_days.value);
    if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('Số ngày phải từ 1 đến 365.');
    await save({ alerts: { contract_days: days } });
  });
}

// ---------------------------------------------------------------------------
function bankCard(b) {
  const known = BANKS.some(([bin]) => bin === b.bin);
  const other = Boolean(b.bin) && !known;
  return `
    <form class="settings-card" data-card="bank" novalidate>
      <h2>Tài khoản nhận tiền</h2>
      <p class="desc">In trên hoá đơn kèm mã QR. Khách quét bằng app ngân hàng là ra đúng số tiền và nội dung chuyển khoản.</p>
      <div class="form-grid">
        <div class="field full"><label for="s-bank">Ngân hàng</label>
          <select id="s-bank" name="bank" class="input">
            <option value="">Chọn ngân hàng</option>
            ${BANKS.map(([bin, name]) => `<option value="${bin}" ${bin === b.bin ? 'selected' : ''}>${esc(name)}</option>`).join('')}
            <option value="other" ${other ? 'selected' : ''}>Ngân hàng khác</option>
          </select></div>
        <div class="field" data-other ${other ? '' : 'hidden'}><label for="s-bname">Tên ngân hàng</label>
          <input id="s-bname" name="bank_name" class="input" maxlength="100" value="${esc(other ? b.bank_name : '')}"></div>
        <div class="field" data-other ${other ? '' : 'hidden'}><label for="s-bin">Mã BIN (6 chữ số)</label>
          <input id="s-bin" name="bin" class="input num" inputmode="numeric" maxlength="8" value="${esc(other ? b.bin : '')}"></div>
        <div class="field"><label for="s-acc">Số tài khoản</label>
          <input id="s-acc" name="account" class="input" inputmode="numeric" maxlength="40" autocomplete="off" value="${esc(b.account)}"></div>
        <div class="field"><label for="s-holder">Tên chủ tài khoản</label>
          <input id="s-holder" name="holder" class="input" maxlength="100" autocomplete="off" value="${esc(b.holder)}"></div>
      </div>
      <div class="qr-preview" data-qr></div>
      <p class="form-error"></p>
      <div class="actions"><button type="submit" class="btn primary">Lưu</button></div>
    </form>`;
}

function bankValues(form) {
  const sel = form.bank.value;
  if (sel === 'other') {
    return { bin: form.bin.value.replace(/\D/g, ''), bank_name: form.bank_name.value.trim() };
  }
  const found = BANKS.find(([bin]) => bin === sel);
  return { bin: found ? found[0] : '', bank_name: found ? found[1] : '' };
}

function bindBank(el) {
  const form = el.querySelector('[data-card=bank]');
  const qrBox = form.querySelector('[data-qr]');
  const update = () => {
    const other = form.bank.value === 'other';
    form.querySelectorAll('[data-other]').forEach((x) => { x.hidden = !other; });
    const { bin, bank_name: bankName } = bankValues(form);
    const account = form.account.value.replace(/\s/g, '');
    if (!/^\d{6}$/.test(bin) || !account) {
      qrBox.innerHTML = '<p class="faint">Chọn ngân hàng và nhập số tài khoản để xem mã QR.</p>';
      return;
    }
    qrBox.innerHTML = `
      ${qrSvg(vietQrPayload({ bin, account, amount: 0, note: '' }), { px: 112, label: 'Mã QR tài khoản nhận tiền' })}
      <div><b>${esc(bankName)}</b><br>${esc(account)}<br>${esc(form.holder.value.trim().toUpperCase())}
        <p class="faint" style="margin-top:6px;font-size:13px">Quét thử bằng app ngân hàng: tên chủ tài khoản hiện ra phải đúng như trên.</p></div>`;
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
  handleSubmit(form, form.querySelector('[type=submit]'), async () => {
    const { bin, bank_name: bankName } = bankValues(form);
    const account = form.account.value.replace(/\s/g, '');
    if (account && !/^\d{6}$/.test(bin)) throw new Error('Vui lòng chọn ngân hàng (hoặc nhập mã BIN 6 chữ số).');
    await saveHouse({ bank: { bin, bank_name: bankName, account, holder: form.holder.value.trim().toUpperCase() } });
  });
}

// ---------------------------------------------------------------------------
function tagHTML(c) {
  return `<span class="tag" data-tag="${esc(c)}">${esc(c)}<button type="button" data-remove-tag aria-label="Bỏ hạng mục ${esc(c)}">${icon('x')}</button></span>`;
}

function categoriesCard(cats) {
  return `
    <form class="settings-card" data-card="categories" novalidate>
      <h2>Hạng mục thu chi</h2>
      <p class="desc">Dùng để phân loại các khoản trong sổ thu chi.</p>
      <div class="tags" data-tags>${cats.map(tagHTML).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:14px">
        <input class="input" data-new-cat maxlength="50" placeholder="Thêm hạng mục, VD: Internet tổng" aria-label="Tên hạng mục mới">
        <button type="button" class="btn" data-add-cat>Thêm</button>
      </div>
      <p class="form-error"></p>
      <div class="actions"><button type="submit" class="btn primary">Lưu</button></div>
    </form>`;
}

function bindCategories(el) {
  const form = el.querySelector('[data-card=categories]');
  const box = form.querySelector('[data-tags]');
  const input = form.querySelector('[data-new-cat]');
  const add = () => {
    const v = input.value.trim();
    if (!v) return;
    const exists = [...box.querySelectorAll('[data-tag]')].some((t) => t.dataset.tag.toLowerCase() === v.toLowerCase());
    if (!exists) box.insertAdjacentHTML('beforeend', tagHTML(v));
    input.value = '';
    input.focus();
  };
  form.querySelector('[data-add-cat]').addEventListener('click', add);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove-tag]');
    if (b) b.closest('[data-tag]').remove();
  });
  handleSubmit(form, form.querySelector('[type=submit]'), async () => {
    if (input.value.trim()) add();
    const cats = [...box.querySelectorAll('[data-tag]')].map((t) => t.dataset.tag);
    if (!cats.length) throw new Error('Cần ít nhất một hạng mục.');
    await save({ categories: cats });
  });
}

// ---------------------------------------------------------------------------
function remoteCard(remote, local) {
  if (S().meta.server_mode) {
    return `
    <form class="settings-card" data-card="remote" novalidate>
      <h2>Mã PIN của chủ nhà</h2>
      <p class="desc">App đang chạy trên máy chủ nên ai cũng phải đăng nhập: chủ nhà dùng mã PIN này, người quản lý dùng tài khoản riêng. Đổi mã PIN sẽ đăng xuất các thiết bị khác đang dùng mã cũ.</p>
      <div class="field">
        <label for="s-pin">Mã PIN mới (4 đến 8 chữ số)</label>
        <input id="s-pin" name="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" class="input" style="max-width:200px">
      </div>
      <p class="form-error"></p>
      <div class="actions"><button type="submit" class="btn primary">Đổi mã PIN</button></div>
    </form>`;
  }
  if (!local) {
    return `
      <section class="settings-card" data-card="remote">
        <h2>Mở app trên điện thoại</h2>
        <p class="desc">Bạn đang dùng app từ một thiết bị khác. Chỉ thay đổi được mục này trên máy tính đang chạy app.</p>
      </section>`;
  }
  return `
    <form class="settings-card" data-card="remote" novalidate>
      <h2>Mở app trên điện thoại</h2>
      <p class="desc">Cho điện thoại mở app bằng mã PIN, trong cùng Wi-Fi hoặc khi đi xa qua Tailscale. Dữ liệu vẫn chỉ lưu trên máy tính này; máy tính cần bật và mở app.</p>
      <label class="check"><input type="checkbox" name="enabled" ${remote.enabled ? 'checked' : ''}><span>Cho phép mở từ điện thoại</span></label>
      <div class="field" style="margin-top:14px">
        <label for="s-pin">${remote.has_pin ? 'Đổi mã PIN (để trống nếu giữ nguyên)' : 'Đặt mã PIN (4 đến 8 chữ số)'}</label>
        <input id="s-pin" name="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="new-password" class="input" style="max-width:200px">
      </div>
      <div data-net style="margin-top:14px"></div>
      <p class="form-error"></p>
      <div class="actions"><button type="submit" class="btn primary">Lưu</button></div>
    </form>`;
}

async function showNetwork(form) {
  const box = form.querySelector('[data-net]');
  if (!box) return;
  const remote = S().settings.remote || {};
  if (!remote.enabled) { box.innerHTML = ''; return; }
  try {
    const net = await api.get('/api/network');
    if (!net.listening_lan) {
      box.innerHTML = `<div class="banner" style="margin:0">${icon('info')}<div class="banner-body"><p class="banner-text">Đóng cửa sổ chạy app rồi mở lại app để điện thoại bắt đầu truy cập được.</p></div></div>`;
      return;
    }
    const urlBlock = (urls, label) => `
      <div class="qr-preview">${qrSvg(urls[0], { px: 112, label })}
        <div>${urls.map((u) => `<div class="lan-url">${esc(u)}</div>`).join('')}</div>
      </div>`;
    const ts = net.tailscale || { installed: false, urls: [] };
    const awake = net.keep_awake || {};
    box.innerHTML = `
      <div class="net-part">
        <h3 class="net-title">Trong cùng Wi-Fi</h3>
        ${net.urls.length
          ? `<p class="muted">Trên điện thoại, mở trình duyệt và vào địa chỉ dưới đây (hoặc quét mã bằng camera):</p>${urlBlock(net.urls, 'Mã QR địa chỉ app trong mạng Wi-Fi')}`
          : '<p class="muted">Máy tính chưa kết nối Wi-Fi hoặc mạng nội bộ.</p>'}
      </div>
      <div class="net-part">
        <h3 class="net-title">Khi đi xa</h3>
        ${ts.urls.length ? `
          <p class="muted">Điện thoại cài Tailscale và đăng nhập cùng tài khoản với máy tính này, rồi mở địa chỉ:</p>
          ${urlBlock(ts.urls, 'Mã QR địa chỉ app qua Tailscale')}` : `
          <p class="muted">Dùng Tailscale (miễn phí) để mở app khi không ở nhà, không cần mở cổng mạng:</p>
          <ol class="steps">
            <li>Cài Tailscale trên máy tính này và trên điện thoại, tải tại <b>tailscale.com/download</b>.</li>
            <li>Đăng nhập cùng một tài khoản ở cả hai nơi.</li>
            <li>${ts.installed ? 'Bật Tailscale trên máy tính (biểu tượng trên thanh menu), rồi mở lại mục này để lấy địa chỉ.' : 'Mở lại mục này để lấy địa chỉ.'}</li>
          </ol>`}
      </div>
      ${awake.active ? `<p class="net-awake">${icon('check')}<span>Máy tính sẽ không tự ngủ trong khi app đang chạy. Nếu là laptop, hãy cắm sạc và để mở nắp máy.</span></p>` : ''}
      <p class="faint" style="font-size:13px;margin-top:10px">Mẹo: trên iPhone bấm nút Chia sẻ rồi "Thêm vào MH chính" để mở app nhanh như một ứng dụng.</p>`;
  } catch (err) {
    box.innerHTML = `<p class="due-text">${esc(err.message)}</p>`;
  }
}

function bindRemote(el, local) {
  if (!local) return;
  const form = el.querySelector('[data-card=remote]');
  showNetwork(form);
  handleSubmit(form, form.querySelector('[type=submit]'), async () => {
    const pin = form.pin.value.trim();
    if (pin && !/^\d{4,8}$/.test(pin)) throw new Error('Mã PIN phải gồm 4 đến 8 chữ số.');
    if (!form.enabled && !pin) throw new Error('Vui lòng nhập mã PIN mới.');
    const res = await api.put('/api/remote', { enabled: form.enabled ? form.enabled.checked : true, pin });
    form.pin.value = '';
    await store.load();
    hooks.chrome();
    toast(res.restart_required ? 'Đã lưu. Đóng cửa sổ chạy app rồi mở lại để áp dụng.' : 'Đã lưu.');
    showNetwork(form);
  });
}

// ---------------------------------------------------------------------------
function dataCard(meta, local) {
  const last = meta.last_backup ? meta.last_backup.replace('T', ' lúc ').replace(/^(\d{4})-(\d{2})-(\d{2})/, '$3/$2/$1') : 'chưa có';
  return `
    <section class="settings-card" data-card="data">
      <h2>Dữ liệu và sao lưu</h2>
      <p class="desc">App tự sao lưu mỗi ngày. Bản sao lưu gần nhất: ${esc(last)}.</p>
      <div class="data-actions">
        <a class="btn" href="/api/export.xlsx" download>${icon('download')}Xuất file Excel${multi() ? ' tất cả nhà' : ''}</a>
        <a class="btn" href="/api/backup.db" download>${icon('download')}Tải bản sao lưu</a>
        ${local ? `<button type="button" class="btn" data-act="backup-now">${icon('check')}Sao lưu ngay</button>` : ''}
      </div>
      ${local ? `
        <div class="data-actions" style="margin-top:10px">
          <button type="button" class="btn" data-act="restore">${icon('upload')}Khôi phục từ bản sao lưu</button>
          <button type="button" class="btn" data-act="import">${icon('upload')}Nhập từ file Excel</button>
        </div>
        <input type="file" accept=".db,application/octet-stream" data-file="restore" hidden>
        <input type="file" accept=".xlsx" data-file="import" hidden>
        <p class="faint" style="font-size:12.5px;margin-top:14px;overflow-wrap:anywhere">Thư mục dữ liệu: ${esc(meta.data_dir || '')}</p>` : ''}
      <p class="faint" style="font-size:12.5px;margin-top:6px">Phiên bản ${esc(meta.version || '')}</p>
    </section>`;
}

function bindData(el, local, p) {
  if (!local) return;
  const card = el.querySelector('[data-card=data]');
  const restoreInput = card.querySelector('[data-file=restore]');
  const importInput = card.querySelector('[data-file=import]');
  card.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    if (b.dataset.act === 'backup-now') {
      b.disabled = true;
      try {
        const res = await api.post('/api/backup-now');
        await store.load();
        toast(`Đã sao lưu: ${res.file}`);
      } catch (err) { showError(err); } finally { b.disabled = false; }
    } else if (b.dataset.act === 'restore') restoreInput.click();
    else if (b.dataset.act === 'import') importInput.click();
  });
  restoreInput.addEventListener('change', async () => {
    const file = restoreInput.files[0];
    restoreInput.value = '';
    if (!file) return;
    const ok = await confirmBox({
      title: 'Khôi phục dữ liệu?',
      message: `Toàn bộ dữ liệu hiện tại${multi() ? ' của tất cả các nhà' : ''} sẽ được thay bằng dữ liệu trong file <b>${esc(file.name)}</b>. App sẽ tự sao lưu dữ liệu hiện tại trước khi khôi phục.`,
      ok: 'Khôi phục', danger: true,
    });
    if (!ok) return;
    try {
      await api.upload('/api/restore', file);
      await refresh();
      toast('Đã khôi phục dữ liệu.');
      location.hash = '#/';
    } catch (err) { showError(err); }
  });
  importInput.addEventListener('change', async () => {
    const file = importInput.files[0];
    importInput.value = '';
    if (!file) return;
    // Nhập thành một nhà mới, hoặc thay dữ liệu của nhà đang sửa cài đặt.
    const hasRooms = S().all.rooms.some((r) => r.property_id === p.id);
    const how = await choiceBox({
      title: 'Nhập file Excel vào đâu?',
      message: `File <b>${esc(file.name)}</b> có thể thành một nhà mới, hoặc ${hasRooms
        ? `thay toàn bộ phòng, người thuê, hoá đơn và thu chi của <b>${esc(houseName(p))}</b>. Các nhà khác không bị ảnh hưởng`
        : `nhập vào <b>${esc(houseName(p))}</b> (chưa có phòng nào)`}. App sẽ tự sao lưu dữ liệu hiện tại trước khi nhập.`,
      choices: hasRooms
        ? [{ label: `Thay dữ liệu nhà ${p.code}`, kind: 'danger', value: 'replace' }, { label: 'Thêm thành nhà mới', kind: 'primary', value: 'new' }]
        : [{ label: 'Thêm thành nhà mới', value: 'new' }, { label: `Nhập vào nhà ${p.code}`, kind: 'primary', value: 'replace' }],
    });
    if (!how) return;
    const wait = modal({ title: 'Đang nhập dữ liệu…', size: 'narrow', dismissable: false, body: '<p class="muted">Vui lòng chờ trong giây lát.</p>' });
    try {
      const res = await api.upload(how === 'new' ? '/api/import-excel?new=1' : `/api/import-excel?property_id=${p.id}`, file);
      wait.close();
      await store.load();
      if (res?.property_id) { view.pid = res.property_id; setScope(res.property_id); }
      toast(how === 'new' ? 'Đã nhập dữ liệu từ Excel thành một nhà mới.' : `Đã nhập dữ liệu từ Excel vào ${houseName(p)}.`);
      location.hash = '#/';
    } catch (err) {
      wait.close();
      showError(err);
    }
  });
}
