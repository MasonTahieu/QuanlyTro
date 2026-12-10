// Khởi động app: kiểm tra đăng nhập, tải dữ liệu, điều hướng giữa các màn hình.
import { api } from './api.js';
import { roomsOwing } from './common.js';
import { openInvoice } from './invoice.js';
import {
  S, activeProps, currentProp, hooks, isOwner, me, multi, refresh, roomDebt, scopeName, setScope, store,
} from './store.js';
import { closeAllModals, icon, modal, showError } from './ui.js';
import { currentPeriod, esc, sum, vnd } from './util.js';
import { APP_VERSION, compareVersions } from './version.js';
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

/** Có nút Đăng xuất không: dùng trên máy khác, hoặc app chạy ở chế độ máy chủ (ai cũng phải đăng nhập). */
function canLogout() {
  const m = S()?.meta || {};
  return Boolean(m.server_mode || !m.local);
}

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
  const last = d.meta.last_backup;
  const who = isOwner()
    ? `<div>${last ? `Sao lưu tự động ${esc(last.slice(8, 10))}/${esc(last.slice(5, 7))} lúc ${esc(last.slice(11, 16))}` : 'Chưa có bản sao lưu'}</div>`
    : `<div class="foot-user">${icon('user')}<span>${esc(me().name)}</span></div>`;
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

async function logout() {
  try { await api.post('/api/logout'); } catch { /* bỏ qua */ }
  store.data = null;
  showLogin();
}

function showLogin(session = null) {
  if (loginShown || versionShown) return;
  loginShown = true;
  closeAllModals();
  $('shell').hidden = true;
  $('boot')?.remove();
  renderLogin($('login-root'), () => start().catch(fatal), session?.has_managers !== undefined ? session : null);
}

async function start() {
  await store.load();
  lastLoad = Date.now();
  loginShown = false;
  current = null;
  $('login-root').replaceChildren();
  $('boot')?.remove();
  $('shell').hidden = false;
  render();
  billing.sendPendingReadings();
}

/**
 * Trình duyệt đang dùng giao diện khác phiên bản với app đang chạy:
 * - app đang chạy cũ hơn: bản cũ chưa tắt sau khi cập nhật, cần mở lại app trên máy tính;
 * - app đang chạy mới hơn: trang này mở từ trước khi cập nhật, chỉ cần tải lại.
 */
function showVersionScreen(serverVersion) {
  if (versionShown) return;
  versionShown = true;
  closeAllModals();
  $('shell').hidden = true;
  $('login-root').replaceChildren();
  const box = $('boot') || $('login-root');
  const newer = compareVersions(serverVersion, APP_VERSION) > 0;
  box.innerHTML = newer ? `
    <div class="login"><div class="login-card">
      <div class="brand-name">App vừa được cập nhật</div>
      <p class="muted" style="margin:10px 0 18px">Tải lại trang để dùng bản mới.</p>
      <button type="button" class="btn primary login-btn" data-act="reload">Tải lại trang</button>
    </div></div>` : `
    <div class="login"><div class="login-card">
      <div class="brand-name">Cần mở lại app</div>
      <p class="muted" style="margin:10px 0 12px">App đã được cập nhật nhưng bản cũ vẫn đang chạy trên máy tính, nên chưa dùng được.</p>
      <ol class="steps" style="text-align:left;margin:0 0 18px">
        <li>Trên máy tính chạy app, đóng cửa sổ Terminal của app (bấm "Kết thúc" nếu máy hỏi).</li>
        <li>Bấm đúp file <b>Mở App Quản Lý Nhà Trọ.command</b>.</li>
      </ol>
      <button type="button" class="btn primary login-btn" data-act="reload">Đã mở lại, tải lại trang</button>
    </div></div>`;
  box.querySelector('[data-act=reload]').addEventListener('click', () => location.reload());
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

// Quay lại tab sau một lúc: tải lại dữ liệu (có thể đã sửa trên thiết bị khác).
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !store.data || loginShown || versionShown) return;
  if (Date.now() - lastLoad < 30000) return;
  lastLoad = Date.now();
  try { await refresh(); } catch (err) { if (err.status !== 401) showError(err); }
});

(async function boot() {
  try {
    const ping = await api.get('/api/ping');
    if (String(ping?.version || '0') !== APP_VERSION) { showVersionScreen(ping?.version); return; }
    const session = await api.get('/api/session');
    if (!session.authenticated) { showLogin(session); return; }
    await start();
  } catch (err) {
    if (err.status === 401) showLogin();
    else fatal(err);
  }
}());
