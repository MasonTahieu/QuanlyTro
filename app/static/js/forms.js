// Biểu mẫu dùng ở nhiều màn hình: phòng, người thuê, trả phòng, khoản thu chi.
import { api } from './api.js';
import { suggestRoomCode } from './common.js';
import { openInvoiceForm } from './invoice.js';
import { scanCccd } from './scan-cccd.js';
import {
  S, canEdit, currentProp, defaultPropertyId, houseName, isOwner, multi, personName, propSettings, property, refresh, room,
  roomInvoices, roomLabel, roomOccupants, roomTenants,
} from './store.js';
import { choiceBox, confirmBox, handleSubmit, icon, modal, seg, showError, toast } from './ui.js';
import {
  addMonths, bindMoneyInputs, esc, fmtDate, money, num, parseMoney, readForm, todayISO, vnd,
} from './util.js';

// ---------------------------------------------------------------------------
// Phòng
// ---------------------------------------------------------------------------
/** Danh sách lựa chọn nhà cho biểu mẫu: các nhà đang dùng, thêm nhà `keepId` nếu đã ngừng dùng. */
function houseChoices(keepId = null) {
  return S().properties.filter((p) => p.active || p.id === keepId);
}

function serviceChecks(services, chosen) {
  return services.map((s) => `
    <label class="check"><input type="checkbox" name="services" data-group="services" value="${esc(s.id)}" ${!chosen || chosen.includes(s.id) ? 'checked' : ''}>
    <span>${esc(s.name)} <span class="faint">${money(s.price)} đ/${s.per === 'person' ? 'người' : 'phòng'}</span></span></label>`).join('')
    || '<span class="faint">Nhà này chưa có phí dịch vụ nào. Thêm trong Cài đặt.</span>';
}

export function openRoomForm(r = null) {
  let pid = r?.property_id ?? defaultPropertyId();
  const houses = houseChoices(r?.property_id);
  const pickHouse = houses.length > 1;
  const locked = Boolean(r) && roomInvoices(r.id).length > 0;
  const servicesOf = (id) => propSettings(id).services || [];
  let suggested = r ? null : suggestRoomCode(pid);
  const m = modal({
    title: r ? `Sửa phòng ${roomLabel(r)}` : 'Thêm phòng',
    body: `
      <form id="room-form" novalidate>
        <div class="form-grid">
          ${pickHouse ? `
            <div class="field full"><label for="r-house" class="req">Nhà</label>
              <select id="r-house" name="property_id" class="input" ${locked ? 'disabled' : ''}>
                ${houses.map((h) => `<option value="${h.id}" ${h.id === pid ? 'selected' : ''}>${esc(h.name)} (${esc(h.code)})</option>`).join('')}
              </select>
              ${locked ? '<span class="hint">Phòng đã có hoá đơn nên không chuyển sang nhà khác được.</span>' : ''}</div>` : ''}
          <div class="field"><label for="r-code" class="req">Mã phòng</label>
            <input id="r-code" name="code" class="input" maxlength="20" value="${esc(r?.code ?? suggested)}" placeholder="VD: P11"></div>
          <div class="field"><label for="r-name">Tên phòng</label>
            <input id="r-name" name="name" class="input" maxlength="100" value="${esc(r && r.name !== r.code ? r.name : '')}" placeholder="Không bắt buộc"></div>
          <div class="field"><label for="r-rent" class="req">Giá thuê mỗi tháng</label>
            <div class="input-wrap"><input id="r-rent" name="rent" class="input num" data-money value="${r ? money(r.rent) : ''}"><span class="suffix">đ</span></div></div>
          <div class="field"><label for="r-floor">Tầng / khu</label>
            <input id="r-floor" name="floor" class="input" maxlength="30" value="${esc(r?.floor || '')}" placeholder="Không bắt buộc"></div>
          <div class="field"><label for="r-area">Diện tích (m²)</label>
            <input id="r-area" name="area" class="input num" data-reading inputmode="decimal" value="${esc(num(r?.area))}"></div>
          <div class="field full"><span class="label">Phí dịch vụ hằng tháng</span>
            <div class="checks" data-svcs>${serviceChecks(servicesOf(pid), r?.services ?? null)}</div></div>
          <div class="field"><label for="r-es">Chỉ số điện hiện tại</label>
            <input id="r-es" name="elec_start" class="input num" data-reading inputmode="decimal" value="${esc(num(r?.elec_start))}">
            <span class="hint">Làm số cũ cho hoá đơn đầu tiên</span></div>
          <div class="field"><label for="r-ws">Chỉ số nước hiện tại</label>
            <input id="r-ws" name="water_start" class="input num" data-reading inputmode="decimal" value="${esc(num(r?.water_start))}"></div>
          <div class="field full"><label for="r-note">Ghi chú</label>
            <textarea id="r-note" name="note" class="input" rows="2">${esc(r?.note || '')}</textarea></div>
        </div>
        <p class="form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn" data-close>Huỷ</button>
           <button type="submit" form="room-form" class="btn primary">${r ? 'Lưu thay đổi' : 'Thêm phòng'}</button>`,
  });
  const form = m.el.querySelector('form');
  bindMoneyInputs(form);
  form.property_id?.addEventListener('change', () => {
    pid = Number(form.property_id.value);
    const keep = r && r.property_id === pid ? r.services ?? null : null;
    form.querySelector('[data-svcs]').innerHTML = serviceChecks(servicesOf(pid), keep);
    if (!r && form.code.value.trim() === suggested) {
      suggested = suggestRoomCode(pid);
      form.code.value = suggested;
    }
  });
  handleSubmit(form, m.el.querySelector('[type=submit]'), async () => {
    const v = readForm(form);
    if (!v.code) throw new Error('Vui lòng nhập mã phòng.');
    if ([v.area, v.elec_start, v.water_start].some(Number.isNaN)) throw new Error('Diện tích hoặc chỉ số không hợp lệ.');
    const services = servicesOf(pid);
    const picked = v.services || [];
    const body = {
      ...v,
      property_id: pid,
      name: v.name || v.code,
      rent: v.rent || 0,
      services: !services.length || picked.length === services.length ? null : picked,
    };
    if (r) await api.put(`/api/rooms/${r.id}`, body);
    else await api.post('/api/rooms', body);
    m.close();
    await refresh();
    const where = multi() && (!currentProp() || currentProp().id !== pid) ? ` (${houseName(property(pid))})` : '';
    toast(r ? `Đã lưu phòng ${body.code}${where}.` : `Đã thêm phòng ${body.code}${where}.`);
  });
}

export async function deleteRoom(r) {
  const ok = await confirmBox({ title: `Xoá phòng ${esc(roomLabel(r))}?`, message: 'Phòng sẽ bị xoá khỏi danh sách.', ok: 'Xoá phòng', danger: true });
  if (!ok) return false;
  await api.del(`/api/rooms/${r.id}`);
  await refresh();
  toast(`Đã xoá phòng ${roomLabel(r)}.`);
  return true;
}

// ---------------------------------------------------------------------------
// Người thuê
// ---------------------------------------------------------------------------
export function openTenantForm({ tenant: t = null, roomId = null } = {}) {
  const d = S();
  const rid = t?.room_id ?? roomId ?? d.rooms.find((r) => r.status === 'vacant')?.id ?? d.rooms[0]?.id;
  if (!rid) { toast('Hãy thêm phòng trước khi thêm người thuê.', 'error'); return; }
  const roomOption = (r) => {
    const others = roomTenants(r.id).filter((x) => x.id !== t?.id);
    const note = others.length ? ` (đang thuê: ${others.map((x) => x.name).join(', ')})` : ' (trống)';
    return `<option value="${r.id}" ${r.id === rid ? 'selected' : ''}>${esc(r.code)}${esc(note)}</option>`;
  };
  // Nhiều nhà: liệt kê phòng của mọi nhà đang dùng, chia nhóm theo nhà (để chuyển được sang nhà khác).
  const houses = houseChoices(room(rid)?.property_id);
  const roomOptions = houses.length > 1
    ? houses.map((h) => {
      const rooms = d.all.rooms.filter((r) => r.property_id === h.id);
      return rooms.length ? `<optgroup label="${esc(h.name)}">${rooms.map(roomOption).join('')}</optgroup>` : '';
    }).join('')
    : d.all.rooms.filter((r) => r.property_id === houses[0]?.id || r.id === rid).map(roomOption).join('');
  // Thêm từ trang phòng đang có người: là người ở cùng, lấy ngày vào ở và hạn hợp đồng theo người thuê chính.
  const mate = !t && roomId ? roomTenants(roomId)[0] : null;
  const m = modal({
    title: t ? `Sửa thông tin ${t.name}` : mate ? `Thêm người ở cùng phòng ${roomLabel(roomId)}` : 'Thêm người thuê',
    size: 'wide',
    body: `
      <form id="tenant-form" novalidate>
        <fieldset class="fieldset">
          <div class="scan-row">
            <button type="button" class="btn" data-act="scan-cccd">${icon('qr')}Quét CCCD</button>
            <span class="hint" data-out="scan-note">Quét mã QR trên thẻ để điền họ tên, số CCCD, ngày sinh, giới tính và địa chỉ thường trú.</span>
          </div>
          <div class="form-grid">
            <div class="field"><label for="t-name" class="req">Họ và tên</label>
              <input id="t-name" name="name" class="input" maxlength="100" value="${esc(t?.name || '')}" autocomplete="off"></div>
            <div class="field"><label for="t-room" class="req">Phòng</label>
              <select id="t-room" name="room_id" class="input">${roomOptions}</select></div>
            <div class="field"><label for="t-phone">Số điện thoại</label>
              <input id="t-phone" name="phone" class="input" type="tel" maxlength="30" value="${esc(t?.phone || '')}" autocomplete="off"></div>
            <div class="field"><label for="t-id">Số CCCD</label>
              <input id="t-id" name="id_number" class="input" inputmode="numeric" maxlength="30" value="${esc(t?.id_number || '')}" autocomplete="off"></div>
            <div class="field"><label for="t-birth">Ngày sinh</label>
              <input id="t-birth" name="birth_date" class="input" type="date" value="${esc(t?.birth_date || '')}"></div>
            <div class="field"><label for="t-gender">Giới tính</label>
              <select id="t-gender" name="gender" class="input">
                ${['', 'Nam', 'Nữ'].map((g) => `<option value="${g}" ${(t?.gender || '') === g ? 'selected' : ''}>${g || 'Chưa chọn'}</option>`).join('')}
              </select></div>
            <div class="field"><label for="t-email">Email</label>
              <input id="t-email" name="email" class="input" type="email" maxlength="100" value="${esc(t?.email || '')}" autocomplete="off"></div>
            <div class="field"><label for="t-occ">Số người ở</label>
              <input id="t-occ" name="occupants" class="input num" type="number" min="1" max="20" value="${t?.occupants || 1}"></div>
            <div class="field"><label for="t-home">Quê quán / địa chỉ thường trú</label>
              <input id="t-home" name="hometown" class="input" maxlength="200" value="${esc(t?.hometown || '')}"></div>
            <div class="field"><label for="t-veh">Xe (biển số)</label>
              <input id="t-veh" name="vehicle" class="input" maxlength="100" value="${esc(t?.vehicle || '')}" placeholder="VD: 29B1-123.45"></div>
          </div>
        </fieldset>
        <fieldset class="fieldset">
          <div class="fieldset-title">${icon('calendar')}Hợp đồng</div>
          <div class="form-grid">
            <div class="field"><label for="t-start">Ngày bắt đầu</label>
              <input id="t-start" name="start_date" class="input" type="date" value="${esc(t ? t.start_date || '' : mate?.start_date || todayISO())}"></div>
            <div class="field"><label for="t-end">Ngày kết thúc</label>
              <input id="t-end" name="end_date" class="input" type="date" value="${esc(t ? t.end_date || '' : mate?.end_date || '')}">
              <div class="quick" data-quick="end">
                <button type="button" data-months="6">6 tháng</button><button type="button" data-months="12">1 năm</button><button type="button" data-months="24">2 năm</button>
              </div></div>
            <div class="field"><label for="t-dep">Tiền cọc</label>
              <div class="input-wrap"><input id="t-dep" name="deposit" class="input num" data-money value="${t ? money(t.deposit) : ''}"><span class="suffix">đ</span></div>
              <div class="quick" data-quick="deposit"><button type="button" data-rent="1">1 tháng tiền phòng</button><button type="button" data-rent="2">2 tháng</button></div></div>
            <div class="field full"><label for="t-note">Ghi chú</label>
              <textarea id="t-note" name="note" class="input" rows="2">${esc(t?.note || '')}</textarea></div>
          </div>
        </fieldset>
        <fieldset class="fieldset">
          <div class="fieldset-title">${icon('home')}Tạm trú</div>
          <div class="form-grid">
            <div class="field"><label for="t-res">Đăng ký tạm trú</label>
              <select id="t-res" name="residence_status" class="input">
                ${[['', 'Chưa đăng ký'], ['submitted', 'Đã nộp hồ sơ'], ['registered', 'Đã được đăng ký']]
    .map(([v, l]) => `<option value="${v}" ${(t?.residence_status || '') === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
              <span class="hint">Ở từ 30 ngày trở lên phải đăng ký tạm trú.</span></div>
            <div class="field" data-res="date"><label for="t-resdate" data-res-label></label>
              <input id="t-resdate" name="residence_date" class="input" type="date" value="${esc(t?.residence_date || '')}"></div>
            <div class="field" data-res="until"><label for="t-resuntil">Hạn tạm trú</label>
              <input id="t-resuntil" name="residence_until" class="input" type="date" value="${esc(t?.residence_until || '')}">
              <div class="quick" data-quick="until"><button type="button" data-until="contract">Theo hợp đồng</button><button type="button" data-until="24">2 năm</button></div>
              <span class="hint">Tối đa 2 năm. Gia hạn trong 15 ngày trước khi hết hạn.</span></div>
          </div>
        </fieldset>
        <p class="form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn" data-close>Huỷ</button>
           <button type="submit" form="tenant-form" class="btn primary">${t ? 'Lưu thay đổi' : mate ? 'Thêm người ở cùng' : 'Thêm người thuê'}</button>`,
  });
  const form = m.el.querySelector('form');
  bindMoneyInputs(form);
  // Phần tạm trú: chỉ hiện ô ngày khi đã nộp / đã đăng ký; hạn tạm trú khi đã đăng ký.
  const showResidence = () => {
    const status = form.residence_status.value;
    form.querySelector('[data-res=date]').hidden = !status;
    form.querySelector('[data-res=until]').hidden = status !== 'registered';
    form.querySelector('[data-res-label]').textContent = status === 'registered' ? 'Ngày được đăng ký' : 'Ngày nộp hồ sơ';
  };
  form.residence_status.addEventListener('change', () => {
    if (form.residence_status.value && !form.residence_date.value) form.residence_date.value = todayISO();
    showResidence();
  });
  showResidence();
  form.querySelector('[data-act=scan-cccd]').addEventListener('click', async () => {
    const r = await scanCccd();
    if (!r) return;
    const fields = [['name', r.name, 'họ tên'], ['id_number', r.id_number, 'số CCCD'], ['birth_date', r.birth_date, 'ngày sinh'],
      ['gender', r.gender, 'giới tính'], ['hometown', r.hometown, 'địa chỉ thường trú']];
    const filled = [];
    for (const [name, value, label] of fields) {
      if (!value) continue;
      form.elements[name].value = value;
      form.elements[name].classList.add('just-filled');
      filled.push(label);
    }
    setTimeout(() => form.querySelectorAll('.just-filled').forEach((x) => x.classList.remove('just-filled')), 2500);
    const note = form.querySelector('[data-out=scan-note]');
    note.textContent = `Đã điền ${filled.join(', ')} từ CCCD. Kiểm tra lại trước khi lưu.`;
    note.classList.add('ok-text');
  });
  form.addEventListener('click', (e) => {
    const b = e.target.closest('.quick button');
    if (!b) return;
    if (b.dataset.until) {
      const from = form.residence_date.value || form.start_date.value || todayISO();
      const max = addMonths(from, 24);
      const wanted = b.dataset.until === 'contract' ? form.end_date.value : max;
      if (!wanted) { toast('Chưa có ngày kết thúc hợp đồng.', 'error'); return; }
      form.residence_until.value = wanted > max ? max : wanted;
    } else if (b.dataset.months) {
      const start = form.start_date.value || todayISO();
      form.end_date.value = addMonths(start, Number(b.dataset.months));
    } else if (b.dataset.rent) {
      const rent = room(Number(form.room_id.value))?.rent || 0;
      form.deposit.value = money(rent * Number(b.dataset.rent));
    }
  });
  handleSubmit(form, m.el.querySelector('[type=submit]'), async () => {
    const v = readForm(form);
    if (!v.name) throw new Error('Vui lòng nhập họ tên người thuê.');
    if (v.start_date && v.end_date && v.end_date < v.start_date) throw new Error('Ngày kết thúc hợp đồng phải sau ngày bắt đầu.');
    if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) throw new Error('Email không hợp lệ, VD: ten@gmail.com.');
    if (v.residence_status === 'registered' && v.residence_date && v.residence_until && v.residence_until < v.residence_date) {
      throw new Error('Hạn tạm trú phải sau ngày được đăng ký.');
    }
    const body = { ...v, room_id: Number(v.room_id), occupants: v.occupants || 1, deposit: v.deposit || 0 };
    if (!t) {
      const others = roomTenants(body.room_id);
      // Hồ sơ đang "gánh" nhiều người nhất: thường là người thuê chính khai "3 người" nhưng chỉ có tên một người.
      const host = [...others].sort((x, y) => (y.occupants || 1) - (x.occupants || 1))[0];
      const total = roomOccupants(body.room_id);
      const adding = body.occupants || 1;
      let shrinkHost = false;
      if (host && (host.occupants || 1) > adding) {
        const label = esc(roomLabel(body.room_id));
        const choice = await choiceBox({
          title: `Phòng ${label} đang tính ${total} người`,
          message: `Hồ sơ của <b>${esc(host.name)}</b> đang ghi ${host.occupants} người ở. Nếu ${esc(body.name)} là một trong số đó, app chỉ thêm thông tin, `
            + `số người của phòng giữ nguyên ${total} (giảm hồ sơ ${esc(host.name)} xuống ${host.occupants - adding} người).<br><br>`
            + `Nếu ${esc(body.name)} mới chuyển đến, phòng sẽ tính <b>${total + adding} người</b> (phí tính theo đầu người cũng theo số này).`,
          choices: [
            { label: 'Người mới chuyển đến', value: 'new' },
            { label: `Đã tính trong ${host.occupants} người`, value: 'inside', kind: 'primary' },
          ],
        });
        if (!choice) return;
        shrinkHost = choice === 'inside';
      } else if (others.length) {
        const ok = await confirmBox({
          title: 'Phòng đang có người thuê',
          message: `Phòng ${esc(roomLabel(body.room_id))} đang có ${esc(others.map((x) => `${x.name} (${x.occupants || 1} người)`).join(', '))}. Nếu khách cũ đã chuyển đi, hãy bấm "Trả phòng" cho khách cũ trước.<br><br>Nếu thêm, phòng sẽ tính là <b>${total + adding} người</b> (phí tính theo đầu người cũng tính theo số này).`,
          ok: 'Vẫn thêm',
        });
        if (!ok) return;
      }
      await api.post('/api/tenants', body);
      if (shrinkHost) {
        const keep = ['room_id', 'name', 'phone', 'id_number', 'birth_date', 'hometown', 'vehicle', 'start_date', 'end_date', 'deposit', 'note'];
        await api.put(`/api/tenants/${host.id}`, { ...Object.fromEntries(keep.map((k) => [k, host[k]])), occupants: host.occupants - adding });
      }
    } else {
      await api.put(`/api/tenants/${t.id}`, body);
    }
    m.close();
    await refresh();
    toast(t ? 'Đã lưu thông tin người thuê.' : `Đã thêm ${body.name} vào phòng ${roomLabel(body.room_id)}.`);
  });
}

export async function deleteTenant(t) {
  const ok = await confirmBox({ title: `Xoá ${t.name}?`, message: 'Thông tin người thuê này sẽ bị xoá hẳn.', ok: 'Xoá', danger: true });
  if (!ok) return false;
  await api.del(`/api/tenants/${t.id}`);
  await refresh();
  toast(`Đã xoá ${t.name}.`);
  return true;
}

// ---------------------------------------------------------------------------
// Trả phòng
// ---------------------------------------------------------------------------
export function openMoveOut(t) {
  const r = room(t.room_id);
  const debt = Math.max(t.balance, 0);
  const deposit = t.deposit || 0;
  const applyDefault = Math.min(debt, deposit);
  const balanceText = debt ? vnd(debt) : t.balance < 0 ? `Trả dư ${vnd(-t.balance)}` : 'Không nợ';
  const m = modal({
    title: `Trả phòng ${r ? roomLabel(r) : ''}`,
    body: `
      <form id="moveout-form" novalidate>
        <p style="margin-bottom:12px"><b>${esc(t.name)}</b> <span class="muted">vào ở từ ${t.start_date ? fmtDate(t.start_date) : '—'}</span></p>
        <dl class="kv" style="margin-bottom:16px">
          <dt>Công nợ hiện tại</dt><dd class="${debt ? 'due-text' : ''}">${balanceText}</dd>
          <dt>Tiền cọc đang giữ</dt><dd>${vnd(deposit)}</dd>
        </dl>
        <div class="banner" style="margin-bottom:16px">${icon('info')}
          <div class="banner-body"><p class="banner-text">Nên lập hoá đơn cuối (tiền phòng, điện nước những ngày đã ở) trước khi xác nhận trả phòng.</p></div>
          <div class="banner-actions"><button type="button" class="btn sm" data-act="final">Lập hoá đơn cuối</button></div>
        </div>
        <div class="form-grid">
          <div class="field"><label for="mo-date" class="req">Ngày trả phòng</label>
            <input id="mo-date" name="date" type="date" class="input" value="${todayISO()}" ${t.start_date ? `min="${t.start_date}"` : ''}></div>
          <div class="field" aria-hidden="true"></div>
          ${deposit ? `
            <div class="field"><label for="mo-apply">Trừ tiền cọc vào nợ</label>
              <div class="input-wrap"><input id="mo-apply" name="apply_deposit" class="input num" data-money value="${money(applyDefault)}" ${debt ? '' : 'disabled'}><span class="suffix">đ</span></div></div>
            <div class="field"><label for="mo-refund">Hoàn cọc cho khách</label>
              <div class="input-wrap"><input id="mo-refund" name="refund" class="input num" data-money value="${money(deposit - applyDefault)}"><span class="suffix">đ</span></div></div>
            <p class="full hint" data-out="summary"></p>
            <label class="check full" data-out="forfeit-row" hidden><input type="checkbox" name="record_forfeit" checked><span data-out="forfeit-text"></span></label>` : ''}
          <div class="field full"><label for="mo-note">Ghi chú</label>
            <input id="mo-note" name="note" class="input" maxlength="500" placeholder="VD: Phòng sạch, bàn giao đủ chìa khoá"></div>
        </div>
        <p class="form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn" data-close>Huỷ</button>
           <button type="submit" form="moveout-form" class="btn primary">Xác nhận trả phòng</button>`,
  });
  const form = m.el.querySelector('form');
  bindMoneyInputs(form);
  const values = () => {
    const apply = deposit && debt ? parseMoney(form.apply_deposit.value) || 0 : 0;
    const refund = deposit ? parseMoney(form.refund.value) || 0 : 0;
    return { apply, refund, forfeit: deposit - apply - refund };
  };
  const update = () => {
    if (!deposit) return;
    const { apply, refund, forfeit } = values();
    const out = form.querySelector('[data-out=summary]');
    const parts = [];
    if (apply > debt) parts.push(`<span class="due-text">Số trừ cọc lớn hơn công nợ (${vnd(debt)}).</span>`);
    if (forfeit < 0) parts.push(`<span class="due-text">Trừ cọc cộng hoàn cọc vượt quá tiền cọc ${vnd(deposit)}.</span>`);
    if (debt - apply > 0) parts.push(`Sau khi trả phòng, khách vẫn còn nợ ${vnd(debt - apply)}.`);
    if (!parts.length) parts.push(refund ? `Hoàn lại cho khách ${vnd(refund)}.` : 'Không hoàn cọc.');
    out.innerHTML = parts.join(' ');
    const row = form.querySelector('[data-out=forfeit-row]');
    row.hidden = !(forfeit > 0);
    form.querySelector('[data-out=forfeit-text]').textContent = `Ghi ${vnd(forfeit)} tiền cọc giữ lại vào sổ thu`;
  };
  form.addEventListener('input', update);
  update();
  form.querySelector('[data-act=final]').addEventListener('click', () => {
    m.close();
    openInvoiceForm({ roomId: t.room_id, tenantId: t.id });
  });
  handleSubmit(form, m.el.querySelector('[type=submit]'), async () => {
    const date = form.date.value;
    if (!date) throw new Error('Vui lòng chọn ngày trả phòng.');
    if (t.start_date && date < t.start_date) throw new Error(`Ngày trả phòng phải từ ngày vào ở (${fmtDate(t.start_date)}) trở đi.`);
    const { apply, refund, forfeit } = values();
    if (apply > debt) throw new Error(`Số tiền trừ cọc lớn hơn công nợ (${vnd(debt)}).`);
    if (forfeit < 0) throw new Error('Tiền trừ cọc cộng tiền hoàn cọc vượt quá tiền cọc.');
    await api.post(`/api/tenants/${t.id}/moveout`, {
      date,
      apply_deposit: apply,
      refund,
      record_forfeit: Boolean(form.record_forfeit?.checked) && forfeit > 0,
      note: form.note.value.trim(),
    });
    m.close();
    await refresh();
    toast(`${t.name} đã trả phòng ${r ? roomLabel(r) : ''}.`);
  });
}

// ---------------------------------------------------------------------------
// Khoản thu / chi
// ---------------------------------------------------------------------------
export function openTxForm({ tx = null, type = 'chi', roomId = null, date = null } = {}) {
  const d = S();
  let kind = tx?.type || type;
  // Tiền phòng tự vào sổ khi thu tiền hoá đơn; ghi tay thêm sẽ bị cộng hai lần.
  const cats = (d.settings.categories || []).filter((c) => c !== 'Tiền phòng');
  if (!cats.length) cats.push('Khác');
  if (tx?.category && !cats.includes(tx.category)) cats.push(tx.category);
  const defaultCat = (k) => {
    if (k === 'chi') return cats.find((c) => c === 'Sửa chữa') || cats.find((c) => c !== 'Tiền phòng') || cats[0];
    return cats.find((c) => c === 'Khác') || cats[0];
  };
  const catOptions = (selected) => cats.map((c) => `<option ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const suggestions = [...new Set(d.transactions.slice().reverse().map((x) => x.content).filter(Boolean))].slice(0, 40);
  const selRoom = tx?.room_id ?? roomId ?? null;
  // Người quản lý chỉ xem được (không sửa được) khoản do người khác ghi.
  const readOnly = Boolean(tx) && !canEdit(tx.created_by);
  const titleFor = (k) => (readOnly ? 'Khoản thu chi' : tx ? 'Sửa khoản thu chi' : k === 'thu' ? 'Ghi khoản thu' : 'Ghi khoản chi');
  // Nhà của khoản: một nhà, 'chung' (chung cho các nhà) hoặc '' (chưa chọn).
  const many = multi();
  let house;
  if (tx) house = tx.room_id ? room(tx.room_id)?.property_id : tx.property_id ?? 'chung';
  else if (selRoom) house = room(selRoom)?.property_id;
  else house = currentProp()?.id ?? (many ? '' : defaultPropertyId());
  const houses = houseChoices(typeof house === 'number' ? house : null);
  const roomOpt = (r, sel) => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${esc(r.code)}</option>`;
  const roomOptions = (h, sel) => {
    const none = '<option value="">Không gắn phòng</option>';
    if (h === 'chung') return none;
    if (h !== '' && h != null) return none + d.all.rooms.filter((r) => r.property_id === Number(h)).map((r) => roomOpt(r, sel)).join('');
    return none + houses.map((p) => {
      const rooms = d.all.rooms.filter((r) => r.property_id === p.id);
      return rooms.length ? `<optgroup label="${esc(p.name)}">${rooms.map((r) => roomOpt(r, sel)).join('')}</optgroup>` : '';
    }).join('');
  };
  // Nhiều nhà: Nhà và Phòng đứng cùng hàng, Hạng mục xuống hàng riêng.
  const catField = `
          <div class="field${many ? ' full' : ''}"><label for="tx-cat">Hạng mục</label>
            <select id="tx-cat" name="category" class="input">${catOptions(tx?.category || defaultCat(kind))}</select>
            <span class="hint">Tiền phòng tự vào sổ khi bấm Thu tiền ở hoá đơn, không cần ghi ở đây.</span></div>`;
  const houseField = many ? `
          <div class="field"><label for="tx-house" class="req">Nhà</label>
            <select id="tx-house" name="house" class="input">
              ${house === '' ? '<option value="" selected disabled>Chọn nhà</option>' : ''}
              ${houses.map((h) => `<option value="${h.id}" ${h.id === house ? 'selected' : ''}>${esc(h.name)}</option>`).join('')}
              ${isOwner() ? `<option value="chung" ${house === 'chung' ? 'selected' : ''}>Chung cho các nhà</option>` : ''}
            </select></div>` : '';
  const roomField = `
          <div class="field"><label for="tx-room">Phòng</label>
            <select id="tx-room" name="room_id" class="input" ${house === 'chung' ? 'disabled' : ''}>${roomOptions(house, selRoom)}</select></div>`;
  const m = modal({
    title: titleFor(kind),
    body: `
      <form id="tx-form" novalidate>
        ${readOnly ? `<div class="banner" style="margin:0 0 14px">${icon('lock')}<div class="banner-body"><p class="banner-text">Khoản này do ${tx.created_by == null ? 'chủ nhà' : esc(personName(tx.created_by))} ghi nên bạn chỉ xem được. Cần sửa thì báo chủ nhà.</p></div></div>` : ''}
        <fieldset class="plain" ${readOnly ? 'disabled' : ''}>
        <div style="margin-bottom:16px">${seg('type', [{ value: 'thu', label: 'Khoản thu' }, { value: 'chi', label: 'Khoản chi' }], kind)}</div>
        <div class="form-grid">
          <div class="field"><label for="tx-amount" class="req">Số tiền</label>
            <div class="input-wrap"><input id="tx-amount" name="amount" class="input num" data-money value="${tx ? money(tx.amount) : ''}" autofocus><span class="suffix">đ</span></div></div>
          <div class="field"><label for="tx-date" class="req">Ngày</label>
            <input id="tx-date" name="date" type="date" class="input" value="${esc(tx?.date || date || todayISO())}"></div>
          <div class="field full"><label for="tx-content" class="req">Nội dung</label>
            <input id="tx-content" name="content" class="input" maxlength="300" list="tx-suggest" value="${esc(tx?.content || '')}" placeholder="VD: Sửa vòi nước phòng P03" autocomplete="off">
            <datalist id="tx-suggest">${suggestions.map((s) => `<option value="${esc(s)}">`).join('')}</datalist></div>
          ${many ? houseField + roomField + catField : catField + roomField}
          <div class="field full"><label for="tx-note">Ghi chú</label>
            <input id="tx-note" name="note" class="input" maxlength="500" value="${esc(tx?.note || '')}"></div>
        </div>
        </fieldset>
        ${tx && tx.created_by != null && isOwner() ? `<p class="hint" style="margin-top:12px">${esc(personName(tx.created_by))} ghi khoản này.</p>` : ''}
        <p class="form-error"></p>
      </form>`,
    foot: readOnly ? '<button type="button" class="btn" data-close>Đóng</button>' : `${tx && isOwner() ? `<button type="button" class="btn danger left" data-act="delete">${icon('trash')}Xoá</button>` : ''}
           <button type="button" class="btn" data-close>Huỷ</button>
           <button type="submit" form="tx-form" class="btn primary">${tx ? 'Lưu thay đổi' : 'Lưu'}</button>`,
  });
  if (readOnly) return;
  const form = m.el.querySelector('form');
  bindMoneyInputs(form);
  form.house?.addEventListener('change', () => {
    house = form.house.value === 'chung' ? 'chung' : Number(form.house.value);
    form.room_id.innerHTML = roomOptions(house, null);
    form.room_id.disabled = house === 'chung';
  });
  form.room_id.addEventListener('change', () => {
    const r = room(Number(form.room_id.value));
    if (!r || !form.house || r.property_id === house) return;
    house = r.property_id;
    form.house.value = String(house);
    form.house.querySelector('option[value=""]')?.remove();
    form.room_id.innerHTML = roomOptions(house, r.id);
  });
  let catTouched = Boolean(tx);
  form.category.addEventListener('change', () => { catTouched = true; });
  m.el.querySelector('[data-seg=type]').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    kind = b.dataset.value;
    m.el.querySelectorAll('[data-seg=type] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    m.setTitle(titleFor(kind));
    if (!catTouched) form.category.value = defaultCat(kind);
  });
  m.el.querySelector('[data-act=delete]')?.addEventListener('click', async () => {
    const ok = await confirmBox({ title: 'Xoá khoản này?', message: `${esc(tx.content)}: ${vnd(tx.amount)}`, ok: 'Xoá', danger: true });
    if (!ok) return;
    try {
      await api.del(`/api/transactions/${tx.id}`);
      m.close();
      await refresh();
      toast('Đã xoá khoản thu chi.');
    } catch (err) { showError(err); }
  });
  handleSubmit(form, m.el.querySelector('[type=submit]'), async () => {
    const amount = parseMoney(form.amount.value);
    if (!amount || amount <= 0) throw new Error('Vui lòng nhập số tiền.');
    const content = form.content.value.trim();
    if (!content) throw new Error('Vui lòng nhập nội dung.');
    if (!form.date.value) throw new Error('Vui lòng chọn ngày.');
    if (many && (house === '' || house == null)) throw new Error(isOwner() ? 'Vui lòng chọn nhà, hoặc chọn "Chung cho các nhà".' : 'Vui lòng chọn nhà.');
    const roomIdValue = form.room_id.value && house !== 'chung' ? Number(form.room_id.value) : null;
    const body = {
      type: kind,
      date: form.date.value,
      amount,
      category: form.category.value,
      property_id: house === 'chung' ? null : roomIdValue ? room(roomIdValue)?.property_id : Number(house) || null,
      room_id: roomIdValue,
      content,
      note: form.note.value.trim(),
    };
    if (tx) await api.put(`/api/transactions/${tx.id}`, body);
    else await api.post('/api/transactions', body);
    m.close();
    await refresh();
    toast(tx ? 'Đã lưu khoản thu chi.' : `Đã ghi ${kind === 'thu' ? 'khoản thu' : 'khoản chi'} ${vnd(amount)}.`);
  });
}

// ---------------------------------------------------------------------------
// Nộp tiền mặt cho chủ nhà
// ---------------------------------------------------------------------------
/**
 * Người quản lý báo đã nộp tiền (chờ chủ xác nhận), hoặc chủ nhà ghi đã nhận tiền của một người quản lý.
 * `suggested`: số tiền điền sẵn (tiền đang giữ).
 */
export function openHandoverForm({ userId = null, suggested = 0 } = {}) {
  const owner = isOwner();
  const name = owner ? personName(userId) : '';
  const m = modal({
    title: owner ? `Ghi đã nhận tiền từ ${name}` : 'Nộp tiền cho chủ nhà',
    size: 'narrow',
    body: `
      <form id="ho-form" novalidate>
        <div class="form-grid">
          <div class="field"><label for="ho-amount" class="req">Số tiền</label>
            <div class="input-wrap"><input id="ho-amount" name="amount" class="input num" data-money value="${suggested > 0 ? money(suggested) : ''}" autofocus><span class="suffix">đ</span></div></div>
          <div class="field"><label for="ho-date" class="req">Ngày</label>
            <input id="ho-date" name="date" type="date" class="input" value="${todayISO()}"></div>
          <div class="field full"><label for="ho-note">Ghi chú</label>
            <input id="ho-note" name="note" class="input" maxlength="300" ${owner ? '' : 'placeholder="VD: Tiền phòng tháng này"'}></div>
        </div>
        <p class="hint" style="margin-top:12px">${owner
    ? `Số tiền được trừ ngay khỏi tiền ${esc(name)} đang giữ.`
    : 'Khi chủ nhà xác nhận đã nhận, số tiền này mới được trừ khỏi tiền bạn đang giữ.'}</p>
        <p class="form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn" data-close>Huỷ</button>
           <button type="submit" form="ho-form" class="btn primary">${owner ? 'Ghi đã nhận' : 'Báo đã nộp'}</button>`,
  });
  const form = m.el.querySelector('form');
  bindMoneyInputs(form);
  handleSubmit(form, m.el.querySelector('[type=submit]'), async () => {
    const amount = parseMoney(form.amount.value);
    if (!amount || amount <= 0) throw new Error('Vui lòng nhập số tiền.');
    if (!form.date.value) throw new Error('Vui lòng chọn ngày.');
    await api.post('/api/handovers', {
      ...(owner ? { user_id: userId } : {}), amount, date: form.date.value, note: form.note.value.trim(),
    });
    m.close();
    await refresh();
    toast(owner ? `Đã ghi nhận ${vnd(amount)} từ ${name}.` : `Đã báo nộp ${vnd(amount)}. Chờ chủ nhà xác nhận.`);
  });
}
