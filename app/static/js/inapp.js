// App được mở bên trong Zalo, Facebook, Messenger... (bấm vào link trong tin nhắn).
// Trình duyệt riêng của các app này thay bảng chia sẻ của máy bằng bảng của chính nó
// (Zalo chỉ cho gửi tới các cuộc trò chuyện gần đây), và có thể chặn đăng nhập Google.
// Nhắc người dùng mở app bằng Safari / Chrome.
import { copyText, icon, toast } from './ui.js';

const APPS = [
  [/Zalo/i, 'Zalo'],
  [/Messenger|FB_IAB\/MESSENGER/i, 'Messenger'],
  [/FBAN|FBAV|FB_IAB|FBIOS/i, 'Facebook'],
  [/Instagram/i, 'Instagram'],
  [/musical_ly|TikTok|BytedanceWebview/i, 'TikTok'],
  [/\bLine\//i, 'LINE'],
];

/** Tên app đang chứa trang này (Zalo, Facebook...), hoặc null nếu đang mở bằng trình duyệt thật. */
export function inAppName(ua = navigator.userAgent) {
  for (const [re, name] of APPS) if (re.test(ua)) return name;
  return null;
}

const isAndroid = () => /Android/i.test(navigator.userAgent);
// iPad đời mới tự nhận là máy Mac, nhận ra bằng màn hình cảm ứng.
const isIOS = () => !isAndroid() && (/iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const browserName = () => (isIOS() ? 'Safari' : 'Chrome');

/** Đường dẫn mở thẳng trang này bằng Chrome trên Android. */
function chromeIntent() {
  const { host, pathname, search, hash } = location;
  return `intent://${host}${pathname}${search}${hash}#Intent;scheme=https;package=com.android.chrome;end`;
}

function steps(name) {
  const menu = isIOS() ? '⋯' : '⋮';
  return `Bấm nút <b>${menu}</b> ở góc trên bên phải màn hình ${name}, chọn mở bằng trình duyệt (${browserName()}). `
    + `Hoặc bấm <b>Sao chép địa chỉ</b> rồi dán vào ${browserName()}.`;
}

/**
 * Khung nhắc mở bằng trình duyệt. where: 'app' (đầu mỗi trang, có nút Để sau), 'login' (màn đăng nhập),
 * 'share' (dưới các nút của hoá đơn, ngắn gọn).
 */
export function inAppBanner(where = 'app') {
  const name = inAppName();
  if (!name) return '';
  if (where === 'app' && sessionStorage.getItem('inapp-dismissed')) return '';
  const why = where === 'login'
    ? `Đăng nhập Google có thể bị chặn khi mở trong ${name}.`
    : where === 'share'
      ? `Đang mở trong ${name} nên nút Chia sẻ chỉ gửi được trong ${name}. Muốn chọn ứng dụng khác, hãy mở app bằng ${browserName()}.`
      : `Trong ${name}, nút Chia sẻ hoá đơn chỉ gửi được cho các cuộc trò chuyện ${name} gần đây.`;
  return `
    <div class="banner inapp" data-inapp="${where}">${icon('info')}
      <div class="banner-body">
        ${where === 'share' ? '' : `<p class="banner-title">Bạn đang mở app bên trong ${name}</p>`}
        <p class="banner-text">${why} ${where === 'share' ? '' : `Hãy mở bằng ${browserName()}. `}${steps(name)}</p>
        ${where === 'app' ? '<p class="banner-text">Mẹo: mở bằng trình duyệt xong, thêm app vào màn hình chính để lần sau mở thẳng.</p>' : ''}
      </div>
      <div class="banner-actions">
        ${isAndroid() ? `<a class="btn sm primary" href="${chromeIntent()}">Mở bằng Chrome</a>` : ''}
        <button type="button" class="btn sm" data-inapp-act="copy">${icon('copy')}Sao chép địa chỉ</button>
        ${where === 'app' ? '<button type="button" class="btn sm ghost" data-inapp-act="later">Để sau</button>' : ''}
      </div>
    </div>`;
}

/** Gắn nút cho mọi khung nhắc trong root. */
export function bindInAppBanner(root) {
  root.querySelectorAll('[data-inapp]').forEach((box) => {
    box.querySelector('[data-inapp-act=copy]')?.addEventListener('click', async () => {
      try {
        await copyText(`${location.origin}/`);
        toast(`Đã sao chép địa chỉ. Mở ${browserName()} rồi dán vào ô địa chỉ.`);
      } catch {
        toast(`Địa chỉ app: ${location.host}`);
      }
    });
    box.querySelector('[data-inapp-act=later]')?.addEventListener('click', () => {
      sessionStorage.setItem('inapp-dismissed', '1');
      box.remove();
    });
  });
}
