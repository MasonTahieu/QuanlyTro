// Màn hình đăng nhập: ai cũng đăng nhập bằng tài khoản Google.
// Chỉ những email chủ nhà đã thêm vào app (mục Cài đặt > Người quản lý) mới mở được dữ liệu.
import { bindInAppBanner, inAppBanner } from '../inapp.js';
import { icon } from '../ui.js';
import { esc } from '../util.js';

const GOOGLE_ICON = `<svg class="g-logo" viewBox="0 0 18 18" aria-hidden="true" width="18" height="18">
  <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92a8.78 8.78 0 0 0 2.68-6.62z"/>
  <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z"/>
  <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z"/>
  <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z"/>
</svg>`;

const MESSAGES = {
  'auth/popup-closed-by-user': '',
  'auth/cancelled-popup-request': '',
  'auth/popup-blocked': 'Trình duyệt đã chặn cửa sổ đăng nhập. Hãy cho phép cửa sổ bật lên rồi thử lại.',
  'auth/network-request-failed': 'Không có mạng. Hãy kết nối mạng rồi thử lại.',
  'auth/unauthorized-domain': 'Địa chỉ này chưa được phép đăng nhập. Hãy mở app bằng địa chỉ chủ nhà đã gửi.',
};

/**
 * state.status: 'signed-out' (chưa đăng nhập), 'not-member' (email chưa được thêm vào app),
 * 'locked' (tài khoản đã bị khoá).
 * actions: { signIn() -> {status, email} | null, logout(), onReady() }.
 */
export function renderLogin(root, state, actions) {
  const draw = (st) => {
    const email = esc(st.email || '');
    const blocked = st.status === 'not-member' || st.status === 'locked';
    root.innerHTML = `
      <main class="login">
        <div class="login-card">
          ${inAppBanner('login')}
          <div class="brand-name">Quản lý nhà trọ</div>
          ${blocked ? `
            <p class="muted login-help" style="margin-top:10px">${st.status === 'locked'
    ? `Tài khoản <b>${email}</b> đã bị chủ nhà khoá.`
    : `Email <b>${email}</b> chưa được thêm vào app.`}</p>
            <p class="faint" style="margin:0 0 16px">${st.status === 'locked'
    ? 'Nhờ chủ nhà mở khoá trong mục Cài đặt, rồi đăng nhập lại.'
    : 'Gửi email này cho chủ nhà để được thêm vào mục Cài đặt > Người quản lý, rồi đăng nhập lại. Nếu bạn dùng tài khoản Google khác, hãy đăng xuất và chọn lại.'}</p>
            <button type="button" class="btn login-btn" data-act="out">${icon('exit')}Đăng xuất, chọn tài khoản khác</button>
          ` : `
            <p class="muted login-help" style="margin-top:10px">Đăng nhập bằng tài khoản Google mà chủ nhà đã thêm vào app.</p>
            <button type="button" class="btn login-btn google-btn" data-act="google">${GOOGLE_ICON}Đăng nhập bằng Google</button>
          `}
          <p class="form-error" role="alert"></p>
        </div>
      </main>`;
    bindInAppBanner(root);
    const error = root.querySelector('.form-error');
    root.querySelector('[data-act=out]')?.addEventListener('click', () => actions.logout());
    const btn = root.querySelector('[data-act=google]');
    btn?.addEventListener('click', async () => {
      btn.disabled = true;
      error.textContent = '';
      try {
        const res = await actions.signIn();
        if (!res) return; // chuyển sang trang đăng nhập của Google
        if (res.status === 'ready') actions.onReady();
        else draw(res);
      } catch (err) {
        const msg = MESSAGES[err?.code];
        error.textContent = msg ?? (err?.message || String(err));
      } finally {
        btn.disabled = false;
      }
    });
    (btn || root.querySelector('[data-act=out]'))?.focus();
  };
  draw(state);
}
