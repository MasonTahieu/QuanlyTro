// Màn hình đăng nhập khi mở app từ điện thoại / máy khác.
// Chủ nhà nhập mã PIN; người quản lý đăng nhập bằng tên đăng nhập và mật khẩu chủ nhà đã tạo.
import { api } from '../api.js';
import { seg } from '../ui.js';

const MODE_KEY = 'nt_login_mode';

function readMode() {
  try { return localStorage.getItem(MODE_KEY); } catch { return null; }
}
function writeMode(v) {
  try { localStorage.setItem(MODE_KEY, v); } catch { /* chế độ riêng tư: bỏ qua */ }
}

export async function renderLogin(root, onSuccess, session = null) {
  if (!session) {
    try { session = await api.get('/api/session'); } catch { session = {}; }
  }
  const managers = Boolean(session.has_managers);
  let mode = managers && readMode() === 'manager' ? 'manager' : 'owner';

  const formHTML = () => (mode === 'manager' ? `
      <div class="login-fields">
        <div class="field"><label for="login-user">Tên đăng nhập</label>
          <input id="login-user" name="username" class="input" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="30"></div>
        <div class="field"><label for="login-pass">Mật khẩu</label>
          <input id="login-pass" name="password" class="input" type="password" autocomplete="current-password" maxlength="100"></div>
      </div>` : `
      <label for="login-pin" class="sr-only">Mã PIN</label>
      <input id="login-pin" name="pin" class="input pin-input" type="password" inputmode="numeric" maxlength="8" autocomplete="current-password">`);

  const help = () => (mode === 'manager'
    ? 'Đăng nhập bằng tài khoản chủ nhà đã tạo cho bạn.'
    : 'Nhập mã PIN của chủ nhà để mở app trên thiết bị này.');
  const foot = () => (mode === 'manager'
    ? 'Quên mật khẩu? Nhờ chủ nhà đặt lại trong mục Cài đặt.'
    : session.server_mode ? 'Mã PIN do chủ nhà đặt khi cài app lên máy chủ.' : 'Mã PIN được đặt trong mục Cài đặt trên máy tính chạy app.');

  root.innerHTML = `
    <main class="login">
      <div class="login-card">
        <div class="brand-name">Quản lý nhà trọ</div>
        ${managers ? `<div class="login-mode">${seg('mode', [{ value: 'owner', label: 'Chủ nhà' }, { value: 'manager', label: 'Người quản lý' }], mode)}</div>` : ''}
        <p class="muted login-help" style="margin-top:6px">${help()}</p>
        <form novalidate>
          <div data-fields>${formHTML()}</div>
          <p class="form-error" role="alert"></p>
          <button class="btn primary login-btn" type="submit">Mở app</button>
        </form>
        <p class="faint login-foot">${foot()}</p>
      </div>
    </main>`;
  const form = root.querySelector('form');
  const error = form.querySelector('.form-error');
  const button = form.querySelector('button[type=submit]');
  const focusFirst = () => form.querySelector('input')?.focus();
  focusFirst();

  root.querySelector('[data-seg=mode]')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (!b || b.dataset.value === mode) return;
    mode = b.dataset.value;
    writeMode(mode);
    root.querySelectorAll('[data-seg=mode] button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    form.querySelector('[data-fields]').innerHTML = formHTML();
    root.querySelector('.login-help').textContent = help();
    root.querySelector('.login-foot').textContent = foot();
    error.textContent = '';
    focusFirst();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let body;
    if (mode === 'manager') {
      const username = form.username.value.trim();
      const password = form.password.value;
      if (!username) { error.textContent = 'Vui lòng nhập tên đăng nhập.'; form.username.focus(); return; }
      if (!password) { error.textContent = 'Vui lòng nhập mật khẩu.'; form.password.focus(); return; }
      body = { username, password };
    } else {
      const pin = form.pin.value.trim();
      if (!pin) { error.textContent = 'Vui lòng nhập mã PIN.'; form.pin.focus(); return; }
      body = { pin };
    }
    button.disabled = true;
    error.textContent = '';
    try {
      await api.post('/api/login', body);
      onSuccess();
    } catch (err) {
      error.textContent = err.message;
      (mode === 'manager' ? form.password : form.pin).select();
    } finally {
      button.disabled = false;
    }
  });
}
