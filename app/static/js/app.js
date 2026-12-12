// Khởi động app: kiểm tra đăng nhập, tải dữ liệu, điều hướng giữa các màn hình.
import * as cloud from './cloud.js';
import { bindInAppBanner, inAppBanner } from './inapp.js';
import { roomsOwing } from './common.js';
import { fmtBackup } from './download.js';
import { openInvoice } from './invoice.js';
import {
  S, activeProps, currentProp, hooks, isOwner, me, multi, refresh, roomDebt, scopeName, setScope, store,
} from './store.js';
import { closeAllModals, icon, modal, showError } from './ui.js';
import { currentPeriod, esc, sum, vnd } from './util.js';
import { APP_VERSION, compareVersions, latestVersion } from './version.js';
import * as activity from './views/activity.js';
import * as billing from './views/billing.js';
import * as dashboard from './views/dashboard.js';
import { renderLogin } from './views/login.js';
import * as reports from './views/reports.js';
import * as rooms from './views/rooms.js';
import * as settings from './views/settings.js';
import * as tenants from './views/tenants.js';

const VIEWS = {
  '': dashboard,
  phong: rooms,
  'nguoi-thue': tenants,
  'hoa-don': billing,
  'bao-cao': reports,   // gồm cả thu chi từng tháng: #/bao-cao/2026-01
  'nhat-ky': activity,
  'cai-dat': settings,
};
const NAV = [
  { key: '', label: 'Tổng quan', icon: 'home' },
  { key: 'phong', label: 'Phòng', icon: 'door' },
  { key: 'nguoi-thue', label: 'Người thuê', icon: 'users' },
  { key: 'hoa-don', label: 'Hoá đơn', icon: 'receipt' },
  { key: 'bao-cao', label: 'Báo cáo', icon: 'chart' },
  { key: 'nhat-ky', label: 'Nhật ký', icon: 'clock' },
  { key: 'cai-dat', label: 'Cài đặt', icon: 'settings' },
];
const TAB_KEYS = ['', 'phong', 'hoa-don', 'bao-cao'];
/** Mục chỉ chủ nhà dùng. */
const OWNER_ONLY = new Set(['nhat-ky']);

/** Các mục trên thanh điều hướng theo người đang dùng: người quản lý không có Nhật ký, Cài đặt thành Tài khoản. */
function navItems() {
  if (isOwner()) return NAV;
  return NAV.filter((n) => !OWNER_ONLY.has(n.key))
    .map((n) => (n.key === 'cai-dat' ? { ...n, label: 'Tài khoản', icon: 'user' } : n));
}

/** Ai cũng đăng nhập bằng Google nên luôn có nút Đăng xuất. */
const canLogout = () => true;
const SYNC_EVERY = 2 * 60 * 1000; // tải phần thay đổi từ máy khác mỗi 2 phút khi đang mở app

const $ = (id) => document.getElementById(id);
let current = null;
let lastLoad = 0;
let loginShown = false;
let versionShown = false;

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  return { section: parts[0] || '', id: parts[1] || null, query: new URLSearchParams(queryPart), key: raw };
}

function render({ keepScroll = false } = {}) {
  if (!store.data || loginShown || versionShown) return;
  const route = parseHash();
  // Mục Thu chi cũ đã gộp vào Báo cáo: đường dẫn cũ (đã lưu dấu trang) mở thu chi tháng này.
  if (route.section === 'thu-chi') { location.replace(`#/bao-cao/${currentPeriod()}`); return; }
  const view = VIEWS[route.section];
  if (!view || (OWNER_ONLY.has(route.section) && !isOwner())) { location.replace('#/'); return; }
  const same = current && current.key === route.key;
  const y = window.scrollY;
  const root = $('view');
  const el = document.createElement('div');
  el.className = 'view';
  root.replaceChildren(el);
  try {
    view.render(el, route);
  } catch (err) {
    console.error(err);
    el.innerHTML = `<div class="sheet"><div class="empty"><strong>Không hiển thị được trang này</strong><p>${esc(err.message)}</p></div></div>`;
  }
  const t = typeof view.title === 'function' ? view.title(route) : view.title;
  document.title = `${t} – ${scopeName()}`;
  updateChrome(route.section);
  if (same && keepScroll) window.scrollTo(0, y);
  else if (!same) {
    window.scrollTo(0, 0);
    if (current) root.focus({ preventScroll: true });
  }
  current = route;
}

// ----- chọn nhà -----
const mobile = window.matchMedia('(max-width: 820px)');
let houseMenu = null;

function brandHTML() {
  const d = S();
  if (!multi()) {
    const p = d.properties[0];
    return `<div class="brand-name">${esc(p?.name || 'Nhà trọ của tôi')}</div><div class="brand-sub">Sổ quản lý nhà trọ</div>`;
  }
  const p = currentProp();
  const rooms = p ? d.all.rooms.filter((r) => r.property_id === p.id).length : d.rooms.length;
  const sub = p ? (p.active ? `${rooms} phòng` : 'Đã ngừng dùng') : `${activeProps().length} nhà, ${rooms} phòng`;
  return `
    <button type="button" class="brand-switch" data-act="houses" aria-haspopup="dialog" aria-expanded="${houseMenu ? 'true' : 'false'}"
      aria-label="Đang xem: ${esc(scopeName())}. Bấm để chọn nhà khác">
      <span class="brand-text"><span class="brand-name">${esc(scopeName())}</span><span class="brand-sub">${esc(sub)}</span></span>
      ${icon('down')}
    </button>`;
}

function houseMenuHTML() {
  const d = S();
  const sc = String(d.scope);
  const debtOf = (pids) => sum(d.all.rooms.filter((r) => pids.has(r.property_id)), (r) => roomDebt(r.id));
  const opt = (value, tag, name, sub, debt) => {
    const on = sc === String(value);
    return `
      <button type="button" class="house-opt" data-scope="${value}" ${on ? 'aria-current="true"' : ''}>
        ${tag}
        <span class="house-opt-body"><span class="house-opt-name">${esc(name)}</span>
          <span class="house-opt-sub">${esc(sub)}${debt > 0 ? `, <span class="due-text">còn nợ ${vnd(debt)}</span>` : ''}</span></span>
        ${on ? icon('check') : ''}
      </button>`;
  };
  const houseOpt = (p) => {
    const rooms = d.all.rooms.filter((r) => r.property_id === p.id);
    const vacant = rooms.filter((r) => r.status === 'vacant').length;
    const sub = `${rooms.length} phòng${vacant ? `, ${vacant} trống` : ''}`;
    return opt(p.id, `<span class="house-tag">${esc(p.code)}</span>`, p.name, sub, debtOf(new Set([p.id])));
  };
  const active = activeProps();
  const inactive = d.properties.filter((p) => !p.active);
  const allRooms = d.all.rooms.filter((r) => active.some((p) => p.id === r.property_id)).length;
  return `
    ${opt('all', `<span class="house-tag all">${icon('home')}</span>`, 'Tất cả nhà', `${active.length} nhà, ${allRooms} phòng`,
      debtOf(new Set(active.map((p) => p.id))))}
    ${active.map(houseOpt).join('')}
    ${inactive.length ? `<div class="house-menu-label">Đã ngừng dùng</div>${inactive.map(houseOpt).join('')}` : ''}
    ${isOwner() ? `<a class="house-menu-link" href="#/cai-dat">${icon('settings')}Quản lý các nhà</a>` : ''}`;
}

function pickScope(value) {
  closeHouseMenu(false);
  setScope(value === 'all' ? 'all' : Number(value));
  document.querySelector('.sidebar [data-act=houses]')?.focus();
}

function closeHouseMenu(restoreFocus = true) {
  if (!houseMenu) return;
  const { el, onDoc } = houseMenu;
  houseMenu = null;
  el.remove();
  document.removeEventListener('mousedown', onDoc, true);
  const btn = document.querySelector('.sidebar [data-act=houses]');
  btn?.setAttribute('aria-expanded', 'false');
  if (restoreFocus) btn?.focus();
}

function openHouseMenu(btn) {
  if (houseMenu) { closeHouseMenu(); return; }
  if (mobile.matches || !btn.closest('.sidebar')) {
    const m = modal({ title: 'Chọn nhà', size: 'narrow', body: `<div class="house-list">${houseMenuHTML()}</div>` });
    m.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-scope]');
      if (b) { m.close(); setScope(b.dataset.scope === 'all' ? 'all' : Number(b.dataset.scope)); }
      else if (e.target.closest('a')) m.close();
    });
    return;
  }
  const sidebar = btn.closest('.sidebar');
  const el = document.createElement('div');
  el.className = 'house-menu';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Chọn nhà');
  el.innerHTML = houseMenuHTML();
  const br = btn.getBoundingClientRect();
  const sr = sidebar.getBoundingClientRect();
  el.style.top = `${br.bottom - sr.top + 6}px`;
  el.style.left = `${br.left - sr.left}px`;
  sidebar.appendChild(el);
  const onDoc = (e) => { if (!el.contains(e.target) && !btn.contains(e.target)) closeHouseMenu(false); };
  document.addEventListener('mousedown', onDoc, true);
  houseMenu = { el, onDoc };
  btn.setAttribute('aria-expanded', 'true');
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-scope]');
    if (b) pickScope(b.dataset.scope);
    else if (e.target.closest('a')) closeHouseMenu(false);
  });
  el.addEventListener('keydown', (e) => {
    const items = [...el.querySelectorAll('button, a')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeHouseMenu(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
  (el.querySelector('[aria-current]') || el.querySelector('button')).focus();
}

function updateChrome(section = current?.section ?? '') {
  const d = S();
  if (!d) return;
  if (houseMenu) closeHouseMenu(false);
  $('brand').innerHTML = brandHTML();
  $('top-brand').innerHTML = brandHTML();
  const owing = roomsOwing().length;
  const nav = navItems();
  $('nav').innerHTML = nav.map((n) => `
    <a href="#/${n.key}" ${n.key === section ? 'aria-current="page"' : ''}>${icon(n.icon)}<span>${n.label}</span>
      ${n.key === 'hoa-don' && owing ? `<span class="count" title="${owing} phòng còn nợ">${owing}</span>` : ''}</a>`).join('');
  $('tabbar').innerHTML = `${nav.filter((n) => TAB_KEYS.includes(n.key)).map((n) => `
    <a href="#/${n.key}" ${n.key === section ? 'aria-current="page"' : ''}>${icon(n.icon, 'lg')}<span>${n.label}</span></a>`).join('')}
    <button type="button" data-act="more" ${TAB_KEYS.includes(section) ? '' : 'aria-current="page"'}>${icon('menu', 'lg')}<span>Thêm</span></button>`;
  const email = cloud.info().email || '';
  const who = `<div class="foot-user" title="${esc(email)}">${icon('user')}<span>${esc(isOwner() ? email : me().name)}</span></div>`
    + (isOwner() ? `<div>Sao lưu: ${esc(fmtBackup(d.meta.last_backup))}</div>` : '');
  $('sidebar-foot').innerHTML = `
    ${who}
    ${canLogout() ? `<button type="button" data-act="logout">${icon('exit')} Đăng xuất</button>` : ''}`;
}

function openMore() {
  const items = navItems().filter((n) => !TAB_KEYS.includes(n.key));
  const m = modal({
    title: 'Mục khác',
    size: 'narrow',
    body: `
      <nav class="more-list" aria-label="Mục khác">
        ${items.map((n) => `<a href="#/${n.key}">${icon(n.icon)}${n.label}</a>`).join('')}
        ${canLogout() ? `<button type="button" data-act="logout">${icon('exit')}Đăng xuất</button>` : ''}
      </nav>`,
  });
  m.el.querySelector('[data-act=logout]')?.addEventListener('click', () => { m.close(); logout(); });
}

export async function logout() {
  store.data = null;
  try { await cloud.logOut(); } catch { /* bỏ qua */ }
  location.reload();
}

/** Màn đăng nhập. state: {status: 'signed-out' | 'not-member' | 'locked', email}. */
function showLogin(state = { status: 'signed-out' }) {
  if (loginShown || versionShown) return;
  loginShown = true;
  closeAllModals();
  $('shell').hidden = true;
  $('boot')?.remove();
  renderLogin($('login-root'), state, {
    signIn: () => cloud.signIn(),
    logout,
    onReady: () => start().catch(fatal),
  });
}

async function start() {
  await store.load();
  lastLoad = Date.now();
  loginShown = false;
  current = null;
  $('login-root').replaceChildren();
  $('boot')?.remove();
  $('shell').hidden = false;
  $('inapp-root').innerHTML = inAppBanner('app');
  bindInAppBanner($('inapp-root'));
  render();
  billing.sendPendingReadings();
}

/** Đã có bản app mới trên máy chủ: trang này mở từ trước khi cập nhật, cần tải lại. */
function showVersionScreen() {
  if (versionShown) return;
  versionShown = true;
  closeAllModals();
  $('shell').hidden = true;
  $('login-root').replaceChildren();
  const box = $('boot') || $('login-root');
  box.innerHTML = `
    <div class="login"><div class="login-card">
      <div class="brand-name">App vừa được cập nhật</div>
      <p class="muted" style="margin:10px 0 18px">Tải lại trang để dùng bản mới. Những gì bạn đã ghi vẫn được giữ.</p>
      <button type="button" class="btn primary login-btn" data-act="reload">Tải lại trang</button>
    </div></div>`;
  box.querySelector('[data-act=reload]').addEventListener('click', () => location.reload());
}

async function checkVersion() {
  const latest = await latestVersion();
  if (latest && compareVersions(latest, APP_VERSION) > 0) {
    showVersionScreen();
    return false;
  }
  return true;
}

/** Tải phần thay đổi từ máy khác; có gì mới thì vẽ lại. */
let syncing = false;
async function syncNow() {
  if (syncing || !store.data || loginShown || versionShown) return;
  syncing = true;
  try {
    lastLoad = Date.now();
    if (await cloud.sync()) await refresh();
  } catch (err) {
    if (err.status === 401) showLogin();
    else console.warn('Không tải được thay đổi', err);
  } finally {
    syncing = false;
  }
}

function fatal(err) {
  if (err?.versionMismatch) return;
  console.error(err);
  const box = $('boot') || $('login-root');
  box.innerHTML = `
    <div class="login"><div class="login-card">
      <div class="brand-name">Không mở được app</div>
      <p class="muted" style="margin:10px 0 16px">${esc(err?.message || String(err))}</p>
      <button type="button" class="btn primary" data-act="reload">Thử lại</button>
    </div></div>`;
  box.querySelector('[data-act=reload]').addEventListener('click', () => location.reload());
}

// ----- sự kiện chung -----
hooks.rerender = () => render({ keepScroll: true });
hooks.chrome = () => updateChrome();
hooks.versionMismatch = showVersionScreen;

window.addEventListener('hashchange', () => { closeAllModals(); closeHouseMenu(false); render(); });
window.addEventListener('auth-required', () => showLogin());
// Lần ghi đã báo xong (lúc mất mạng) nhưng sau đó máy chủ từ chối: báo và tải lại dữ liệu.
cloud.onWriteError((err) => {
  showError(err);
  if (store.data) refresh().catch(() => {});
});
window.addEventListener('online', () => syncNow());
setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, SYNC_EVERY);

document.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]');
  if (act?.dataset.act === 'more' && act.closest('#tabbar')) openMore();
  else if (act?.dataset.act === 'logout' && act.closest('#sidebar-foot')) logout();
  else if (act?.dataset.act === 'houses' && act.closest('#brand, #top-brand')) openHouseMenu(act);
});

// Bấm vào một dòng trong bảng: mở trang chi tiết hoặc hoá đơn.
$('view').addEventListener('click', (e) => {
  if (e.target.closest('a, button, input, select, textarea, label')) return;
  const row = e.target.closest('[data-href], [data-inv]');
  if (!row) return;
  if (row.dataset.href) location.hash = row.dataset.href;
  else openInvoice(Number(row.dataset.inv));
});
$('view').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const row = e.target;
  if (!row.matches?.('[data-href], [data-inv]')) return;
  e.preventDefault();
  if (row.dataset.href) location.hash = row.dataset.href;
  else openInvoice(Number(row.dataset.inv));
});

// Quay lại tab sau một lúc: xem có bản app mới không, tải phần dữ liệu đã sửa trên thiết bị khác.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !store.data || loginShown || versionShown) return;
  if (Date.now() - lastLoad < 30000) return;
  if (await checkVersion()) syncNow();
});

// Lưu giao diện app trong máy để mở được cả khi mất mạng.
if ('serviceWorker' in navigator && !cloud.info().local) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

(async function boot() {
  try {
    if (!(await checkVersion())) return;
    const res = await cloud.init();
    if (res.status !== 'ready') { showLogin(res); return; }
    await start();
  } catch (err) {
    fatal(err);
  }
}());
