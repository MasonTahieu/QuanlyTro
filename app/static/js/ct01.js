// Màn xuất tờ khai tạm trú CT01 (file Word trên đúng mẫu của Thông tư 116/2026/TT-BCA).
// Phần điền chữ nằm ở ct01-fill.js; mẫu gốc (forms/ct01-template.js, ~350 KB) chỉ tải khi mở màn này.
import {
  DOCX_TYPE, addMonthsISO, buildCt01Docx, ct01Problems, ct01Values, idDigits, policeOffice, requestText, residenceUntil,
} from './ct01-fill.js';
import { saveFile } from './download.js';
import { isOwner, room, roomLabel, roomProp, roomTenants, tenant } from './store.js';
import { icon, modal, showError, toast } from './ui.js';
import { esc, fmtDate, noAccent, todayISO } from './util.js';

let templatePromise = null;
const loadTemplate = () => {
  if (!templatePromise) templatePromise = import('./forms/ct01-template.js').catch((e) => { templatePromise = null; throw e; });
  return templatePromise;
};

const canShareDocx = () => {
  if (!navigator.share || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([''], 'x.docx', { type: DOCX_TYPE })] });
  } catch { return false; }
};

const fileSlug = (s) => noAccent(String(s || '')).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Mở màn xuất tờ khai cho người thuê `tenantId` (chọn thêm người cùng phòng nếu cần). */
export function openCt01(tenantId) {
  const first = tenant(tenantId);
  if (!first) { toast('Không tìm thấy người thuê.', 'error'); return; }
  const r = room(first.room_id);
  const prop = roomProp(first.room_id) || {};
  const today = todayISO();
  // Người đang ở cùng phòng; người được bấm đứng đầu (kể cả khi đã trả phòng, để in lại).
  const roommates = roomTenants(first.room_id).filter((t) => t.id !== first.id);
  const people = [first, ...roommates];
  const owner = isOwner();
  const ownerName = String(prop.owner || '').trim();
  const ownerId = owner ? idDigits(prop.owner_id_number) : '';
  const maxUntil = addMonthsISO(today, 24);
  const def = residenceUntil(first, today);

  const personRow = (t) => `
    <label class="check ct-person">
      <input type="checkbox" name="pick" value="${t.id}" ${t.id === first.id ? 'checked' : ''}>
      <span><b>${esc(t.name)}</b> <span class="muted">${[t.birth_date ? fmtDate(t.birth_date) : '', t.id_number ? `CCCD ${esc(t.id_number)}` : ''].filter(Boolean).join(', ')}</span></span>
    </label>`;

  const m = modal({
    title: `Tờ khai tạm trú, phòng ${r ? roomLabel(r) : ''}`,
    size: 'wide',
    body: `
      <form id="ct01-form" novalidate>
        <p class="hint" style="margin-bottom:14px">Mẫu CT01 "Tờ khai thay đổi thông tin cư trú" của Thông tư 116/2026/TT-BCA, giữ nguyên mẫu gốc, app chỉ điền chữ vào chỗ trống. Tải về file Word, in khổ A4, mực đen.</p>
        ${people.length > 1 ? `<fieldset class="fieldset"><div class="form-grid">
            <div class="field full"><span class="label">Người đăng ký</span>
              <div class="ct-people">${people.map(personRow).join('')}</div></div>
            <div class="field full" data-out="mode-row" hidden><span class="label">Cách khai</span>
              <div class="seg" role="group" data-seg="mode">
                <button type="button" data-value="each" aria-pressed="true">Mỗi người một tờ</button>
                <button type="button" data-value="room" aria-pressed="false">Cả phòng một tờ</button>
              </div>
              <span class="hint" data-out="mode-hint"></span></div>
            <div class="full" data-out="household" hidden></div>
          </div></fieldset>` : `<input type="hidden" name="pick" value="${first.id}">`}
        <fieldset class="fieldset">
          <div class="form-grid">
            <div class="field full"><label for="ct-kg">Kính gửi</label>
              <input id="ct-kg" name="kinh_gui" class="input" maxlength="150" value="${esc(policeOffice(prop))}" placeholder="VD: Công an phường Hà Đông, Thành phố Hà Nội">
              <span class="hint">Công an phường/xã nơi có nhà trọ.</span></div>
            <div class="field"><label for="ct-until">Tạm trú đến ngày</label>
              <input id="ct-until" name="until" type="date" class="input" value="${def.until}" min="${today}" max="${maxUntil}">
              <span class="hint">Theo hợp đồng thuê, tối đa 2 năm.</span></div>
            <div class="field" aria-hidden="true"></div>
            <div class="field full"><label for="ct-req">Nội dung đề nghị (mục 10)</label>
              <textarea id="ct-req" name="request" class="input" rows="3" maxlength="400"></textarea></div>
            ${owner ? `
              <label class="check full"><input type="checkbox" name="vneid" ${ownerName && ownerId ? '' : 'disabled'}>
                <span>Chủ nhà đồng ý qua ứng dụng VNeID: ghi họ tên và số CCCD của chủ nhà vào dòng (8)</span></label>
              ${ownerName && ownerId ? '' : '<p class="hint full">Muốn dùng cách này, nhập họ tên và số CCCD của chủ nhà ở Cài đặt, Thông tin nhà trọ.</p>'}` : ''}
          </div>
        </fieldset>
        <div class="banner ct-warn" data-out="warn" hidden>${icon('alert')}
          <div class="banner-body"><p class="banner-title">Còn thiếu</p><ul class="banner-text" data-out="warn-list"></ul>
          <p class="banner-text">Vẫn tải được: chỗ thiếu để trống như mẫu, viết tay sau.</p></div>
        </div>
        <p class="hint" style="margin-top:14px">Khi ký: người kê khai ghi ngày và ký ô (7). Chủ nhà ghi ý kiến đồng ý và ký ô (5), hoặc xác nhận trên VNeID. Nộp tại Công an phường/xã kèm giấy tờ chứng minh chỗ ở hợp pháp (hợp đồng thuê nhà).</p>
        <p class="form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn" data-close>Huỷ</button>
           ${canShareDocx() ? `<button type="button" class="btn" data-act="share">${icon('share')}Chia sẻ</button>` : ''}
           <button type="submit" form="ct01-form" class="btn primary">${icon('download')}Tải file Word</button>`,
  });
  const form = m.el.querySelector('form');
  const errorEl = form.querySelector('.form-error');
  loadTemplate().catch(() => {}); // tải sẵn mẫu trong lúc người dùng xem

  let mode = 'each';
  let requestEdited = false;
  const relations = new Map(); // id người -> quan hệ với chủ hộ (khi gộp một tờ)
  let headId = first.id;

  const picked = () => {
    const ids = new Set([...form.querySelectorAll('input[name=pick]')]
      .filter((x) => x.type === 'hidden' || x.checked).map((x) => Number(x.value)));
    return people.filter((t) => ids.has(t.id));
  };

  const autoRequest = () => {
    const until = form.elements.until.value || def.until;
    const head = people.find((t) => t.id === headId) || first;
    return requestText(r, prop, until, Boolean(head.end_date) && until === head.end_date);
  };

  const renderHousehold = () => {
    const box = form.querySelector('[data-out=household]');
    if (!box) return;
    const list = picked();
    if (!list.some((t) => t.id === headId)) headId = list[0]?.id ?? first.id;
    box.hidden = !(mode === 'room' && list.length > 1);
    if (box.hidden) { box.innerHTML = ''; return; }
    box.innerHTML = `
      <div class="form-grid">
        <div class="field"><label for="ct-head">Chủ hộ (mục 7)</label>
          <select id="ct-head" class="input" data-head>${list.map((t) => `<option value="${t.id}" ${t.id === headId ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
        <div class="field" aria-hidden="true"></div>
        ${list.filter((t) => t.id !== headId).map((t) => `
          <div class="field"><label for="ct-rel-${t.id}">${esc(t.name)}: quan hệ với chủ hộ</label>
            <input id="ct-rel-${t.id}" class="input" data-rel="${t.id}" maxlength="30" value="${esc(relations.get(t.id) || '')}" placeholder="VD: Bạn, Vợ, Con, Anh"></div>`).join('')}
      </div>`;
  };

  const update = () => {
    const list = picked();
    const modeRow = form.querySelector('[data-out=mode-row]');
    if (modeRow) {
      modeRow.hidden = list.length < 2;
      form.querySelector('[data-out=mode-hint]').textContent = mode === 'room'
        ? 'Một tờ khai: chủ hộ khai ở mục 1 đến 9, những người còn lại ở bảng mục 11.'
        : `Xuất ${list.length} tờ khai trong một file, mỗi người là chủ hộ của tờ mình.`;
    }
    renderHousehold();
    if (!requestEdited) form.elements.request.value = autoRequest();
    const opts = { ownerViaVneid: Boolean(form.elements.vneid?.checked), ownerName, ownerId };
    const problems = list.length ? ct01Problems(list, prop, opts, today) : ['Chọn ít nhất một người.'];
    const warn = form.querySelector('[data-out=warn]');
    warn.hidden = !problems.length;
    form.querySelector('[data-out=warn-list]').innerHTML = problems.map((p) => `<li>${esc(p)}</li>`).join('');
  };

  form.addEventListener('change', (e) => {
    if (e.target.matches('[data-head]')) headId = Number(e.target.value);
    if (e.target.name === 'pick' || e.target.matches('[data-head]') || e.target.name === 'until' || e.target.name === 'vneid') update();
  });
  form.addEventListener('input', (e) => {
    if (e.target.name === 'request') requestEdited = e.target.value.trim() !== '' && e.target.value !== autoRequest();
    if (e.target.dataset.rel) relations.set(Number(e.target.dataset.rel), e.target.value);
  });
  form.querySelector('[data-seg=mode]')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b) return;
    mode = b.dataset.value;
    form.querySelectorAll('[data-seg=mode] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    update();
  });
  update();

  /** Các tờ khai (giá trị điền) theo lựa chọn hiện tại. */
  const forms = () => {
    const list = picked();
    if (!list.length) throw new Error('Chọn ít nhất một người để khai.');
    const until = form.elements.until.value;
    if (!until) throw new Error('Nhập ngày hết hạn tạm trú.');
    if (until > maxUntil) throw new Error('Thời hạn tạm trú tối đa 2 năm.');
    const opts = {
      kinhGui: form.elements.kinh_gui.value.trim(),
      request: form.elements.request.value.trim(),
      ownerViaVneid: Boolean(form.elements.vneid?.checked),
      ownerName,
      ownerId,
    };
    if (mode === 'room' && list.length > 1) {
      const head = list.find((t) => t.id === headId) || list[0];
      const members = list.filter((t) => t.id !== head.id)
        .map((t) => ({ tenant: t, relation: String(relations.get(t.id) || '').trim() }));
      return { names: [head.name], values: [ct01Values(head, members, opts)] };
    }
    return { names: list.map((t) => t.name), values: list.map((t) => ct01Values(t, [], opts)) };
  };

  const build = (template) => {
    const { names, values } = forms();
    const who = names.length === 1 ? fileSlug(names[0]) : `${names.length}-nguoi`;
    const name = `To-khai-tam-tru-CT01-${fileSlug(r?.code || '')}-${who}.docx`;
    return new File([buildCt01Docx(template, values)], name, { type: DOCX_TYPE });
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.textContent = '';
    try {
      const file = build(await loadTemplate());
      saveFile(file.name, file, DOCX_TYPE);
      toast('Đã tải tờ khai. Mở bằng Word, in khổ A4, mực đen.');
    } catch (err) {
      if (err instanceof TypeError) showError(new Error('Không tải được mẫu tờ khai. Kiểm tra mạng rồi thử lại.'));
      else errorEl.textContent = err.message;
    }
  });

  m.el.querySelector('[data-act=share]')?.addEventListener('click', async () => {
    errorEl.textContent = '';
    try {
      // Safari chỉ mở bảng chia sẻ ngay sau khi bấm: mẫu đã tải sẵn thì file tạo tức thì.
      const file = build(await loadTemplate());
      await navigator.share({ files: [file], title: 'Tờ khai tạm trú (CT01)' });
    } catch (err) {
      if (err.name === 'AbortError') return;
      if (err.name === 'NotAllowedError') { toast('Tờ khai đã sẵn sàng, bấm Chia sẻ lần nữa.'); return; }
      errorEl.textContent = err.message;
    }
  });
}
