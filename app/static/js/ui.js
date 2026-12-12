// Thành phần giao diện dùng chung: biểu tượng, hộp thoại, thông báo.
import { esc, periodLabel, shiftPeriod } from './util.js';

const ICONS = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  door: 'M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18M14.5 12.5v.01',
  users: 'M16 21v-1.5a4.5 4.5 0 0 0-4.5-4.5h-3A4.5 4.5 0 0 0 4 19.5V21M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM20 21v-1.5a4.5 4.5 0 0 0-3-4.24M15 3.13a4 4 0 0 1 0 7.75',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3',
  wallet: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2zM16.5 14.5v.01',
  chart: 'M4 20V11M10 20V5M16 20v-6M2 20h20',
  settings: 'M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1M15 5v4M9 10v4M17 15v4',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M10 11v6M14 11v6M9 7V4h6v3M6 7l1 13h10l1-13',
  print: 'M7 9V3h10v6M7 17H4v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6h-3M7 14h10v7H7z',
  image: 'M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15.5 9.5v.01',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  share: 'M12 15V3M8 7l4-4 4 4M7 10H5v11h14V10h-2',
  cash: 'M3 7h18v10H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6.5 10v4M17.5 10v4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.8-3.8',
  left: 'M15 18l-6-6 6-6',
  right: 'M9 18l6-6-6-6',
  down: 'M6 9l6 6 6-6',
  back: 'M19 12H5M11 18l-6-6 6-6',
  x: 'M6 6l12 12M18 6 6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  exit: 'M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M10 16l-4-4 4-4M6 12h10',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  drop: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  download: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  upload: 'M12 16V4M7 9l5-5 5 5M5 21h14',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  user: 'M18 21v-1.5a4.5 4.5 0 0 0-4.5-4.5h-3A4.5 4.5 0 0 0 6 19.5V21M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  share: 'M12 15V3M8 7l4-4 4 4M5 12v8h14v-8',
  key: 'M14.5 9.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0zM13 13l7 7M17 17l2-2M15 15l2-2',
  menu: 'M4 7h16M4 12h16M4 17h16',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18v2M18 18h2v2',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V12l3 2',
  lock: 'M6 11h12v10H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  hand: 'M4 14h3l3.5-1.5a1.5 1.5 0 0 1 1.2 2.7L10 16h5l4.2-2.4a1.4 1.4 0 0 1 1.5 2.3L15 20H4z',
};

export function icon(name, cls = '') {
  const d = ICONS[name] || '';
  return `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
}

// ---------------- thông báo nhanh ----------------
export function toast(message, kind = 'ok') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${kind === 'error' ? 'error' : ''}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3200);
}

export function showError(err) {
  if (err?.versionMismatch) return;   // đã có màn hình hướng dẫn mở lại app
  toast(err?.message || String(err), 'error');
}

// ---------------- hộp thoại ----------------
const openModals = [];

export function modal({ title, body = '', foot = '', size = '', onClose, dismissable = true } = {}) {
  const root = document.getElementById('modal-root');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const titleId = `m${Date.now()}${Math.floor(Math.random() * 1000)}`;
  backdrop.innerHTML = `
    <div class="modal ${size}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
      <div class="modal-head">
        <h2 class="modal-title" id="${titleId}">${esc(title)}</h2>
        <button type="button" class="btn ghost icon" data-close aria-label="Đóng">${icon('x')}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${foot ? `<div class="modal-foot">${foot}</div>` : ''}
    </div>`;
  const previousFocus = document.activeElement;
  root.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  const el = backdrop.querySelector('.modal');
  let closed = false;
  const ctrl = {
    el,
    body: el.querySelector('.modal-body'),
    foot: el.querySelector('.modal-foot'),
    setTitle(t) { el.querySelector('.modal-title').textContent = t; },
    close(result) {
      if (closed) return;
      closed = true;
      backdrop.remove();
      openModals.splice(openModals.indexOf(ctrl), 1);
      if (!openModals.length) document.body.style.overflow = '';
      if (previousFocus && previousFocus.focus && document.contains(previousFocus)) previousFocus.focus();
      onClose?.(result);
    },
    dismissable,
  };
  openModals.push(ctrl);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop && ctrl.dismissable) ctrl.close();
  });
  el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => ctrl.close()));
  requestAnimationFrame(() => {
    const first = el.querySelector('[autofocus]') || el.querySelector('.modal-body input:not([type=hidden]):not([disabled]), .modal-body select, .modal-body textarea');
    (first || el.querySelector('[data-close]')).focus({ preventScroll: true });
  });
  return ctrl;
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !openModals.length) return;
  const top = openModals[openModals.length - 1];
  if (top.dismissable) { e.preventDefault(); top.close(); }
});

export function closeAllModals() {
  [...openModals].reverse().forEach((m) => m.close());
}

export function confirmBox({ title = 'Xác nhận', message = '', ok = 'Đồng ý', cancel = 'Huỷ', danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const m = modal({
      title,
      size: 'narrow',
      body: `<p style="color:var(--ink-2)">${message}</p>`,
      foot: `<button type="button" class="btn" data-close>${esc(cancel)}</button>
             <button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-ok autofocus>${esc(ok)}</button>`,
      onClose: () => { if (!answered) resolve(false); },
    });
    m.el.querySelector('[data-ok]').addEventListener('click', () => { answered = true; resolve(true); m.close(); });
  });
}

/** Hộp thoại nhiều lựa chọn. Trả về `value` của nút được bấm, hoặc null nếu huỷ. `message` là HTML. */
export function choiceBox({ title = 'Chọn cách làm', message = '', choices = [], cancel = 'Huỷ' } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const m = modal({
      title,
      size: 'narrow',
      body: `<p style="color:var(--ink-2)">${message}</p>`,
      foot: `<button type="button" class="btn" data-close>${esc(cancel)}</button>
             ${choices.map((c, i) => `<button type="button" class="btn ${c.kind || ''}" data-choice="${i}">${esc(c.label)}</button>`).join('')}`,
      onClose: () => { if (!answered) resolve(null); },
    });
    m.foot?.classList.add('choices');
    m.el.querySelectorAll('[data-choice]').forEach((btn) => btn.addEventListener('click', () => {
      answered = true;
      resolve(choices[Number(btn.dataset.choice)].value);
      m.close();
    }));
  });
}

/** Gắn xử lý submit cho form trong hộp thoại: khoá nút khi đang lưu, hiện lỗi. */
export function handleSubmit(form, button, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    const errorBox = form.querySelector('.form-error');
    if (errorBox) errorBox.textContent = '';
    button.disabled = true;
    try {
      await fn();
    } catch (err) {
      if (errorBox) errorBox.textContent = err.message;
      else showError(err);
    } finally {
      button.disabled = false;
    }
  });
}

// ---------------- chọn tháng ----------------
export function periodPicker(period, { years } = {}) {
  const [y, m] = period.split('-').map(Number);
  const yearList = years || Array.from({ length: 7 }, (_, i) => y - 4 + i);
  if (!yearList.includes(y)) yearList.push(y);
  yearList.sort();
  return `
    <div class="period" data-period="${period}">
      <button type="button" data-shift="-1" aria-label="Tháng trước">${icon('left')}</button>
      <select data-part="month" aria-label="Tháng">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>Tháng ${String(i + 1).padStart(2, '0')}</option>`).join('')}</select>
      <select data-part="year" aria-label="Năm">${yearList.map((yy) => `<option ${yy === y ? 'selected' : ''}>${yy}</option>`).join('')}</select>
      <button type="button" data-shift="1" aria-label="Tháng sau">${icon('right')}</button>
    </div>`;
}

export function bindPeriodPicker(root, onChange) {
  const el = root.querySelector('.period[data-period]');
  if (!el) return;
  const current = () => {
    const m = el.querySelector('[data-part=month]').value.padStart(2, '0');
    const y = el.querySelector('[data-part=year]').value;
    return `${y}-${m}`;
  };
  el.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => onChange(shiftPeriod(el.dataset.period, Number(b.dataset.shift)))));
  el.querySelectorAll('select').forEach((s) => s.addEventListener('change', () => onChange(current())));
}

export function yearPicker(year) {
  return `
    <div class="period" data-year="${year}">
      <button type="button" data-shift="-1" aria-label="Năm trước">${icon('left')}</button>
      <select data-part="year" aria-label="Năm">${Array.from({ length: 9 }, (_, i) => year - 5 + i).map((yy) => `<option ${yy === year ? 'selected' : ''}>${yy}</option>`).join('')}</select>
      <button type="button" data-shift="1" aria-label="Năm sau">${icon('right')}</button>
    </div>`;
}

export function bindYearPicker(root, onChange) {
  const el = root.querySelector('.period[data-year]');
  if (!el) return;
  el.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => onChange(Number(el.dataset.year) + Number(b.dataset.shift))));
  el.querySelector('select').addEventListener('change', (e) => onChange(Number(e.target.value)));
}

export function seg(name, options, value) {
  return `<div class="seg" role="group" data-seg="${name}">${options.map((o) => `<button type="button" data-value="${esc(o.value)}" aria-pressed="${o.value === value}">${esc(o.label)}${o.n !== undefined ? `<span class="n">${o.n}</span>` : ''}</button>`).join('')}</div>`;
}

export function periodTitle(period) {
  return `tháng ${periodLabel(period)}`;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy') ? resolve() : reject(new Error('Không sao chép được')); } catch (e) { reject(e); } finally { ta.remove(); }
  });
}
