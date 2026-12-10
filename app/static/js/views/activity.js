// Nhật ký hoạt động: ai đã thu tiền, lập hoá đơn, sửa hay xoá gì trong app (chỉ chủ nhà xem).
import { api } from '../api.js';
import { houseTag, pageHead } from '../common.js';
import { S, multi, property } from '../store.js';
import { icon } from '../ui.js';
import { esc, localISO, longDate, todayISO } from '../util.js';

export const title = 'Nhật ký hoạt động';

const PAGE = 100;
const ICON = {
  payment: 'cash', invoice: 'receipt', tenant: 'user', room: 'door', transaction: 'wallet', property: 'home',
  user: 'key', session: 'exit', settings: 'settings', data: 'download', handover: 'hand',
};
const filter = { user: '', property: '' };
const list = { items: [], more: false };
let seq = 0;

export function render(el) {
  const d = S();
  const users = d.users || [];
  el.innerHTML = `
    ${pageHead({ title: 'Nhật ký hoạt động', sub: 'Ai đã thu tiền, lập hoá đơn, sửa hay xoá gì trong app. Việc mới nhất ở trên cùng.' })}
    <div class="toolbar">
      <label class="sr-only" for="log-user">Người làm</label>
      <select id="log-user" class="input log-filter" data-f="user">
        <option value="">Mọi người</option>
        <option value="owner" ${filter.user === 'owner' ? 'selected' : ''}>Chủ nhà</option>
        ${users.map((u) => `<option value="${u.id}" ${filter.user === String(u.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
      </select>
      ${multi() ? `
        <label class="sr-only" for="log-house">Nhà</label>
        <select id="log-house" class="input log-filter" data-f="property">
          <option value="">Mọi nhà</option>
          ${d.properties.map((p) => `<option value="${p.id}" ${filter.property === String(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select>` : ''}
    </div>
    <div class="sheet log" data-log aria-live="polite"><p class="empty">Đang tải nhật ký…</p></div>`;
  el.querySelectorAll('[data-f]').forEach((s) => s.addEventListener('change', () => {
    filter[s.dataset.f] = s.value;
    load(el, false);
  }));
  el.querySelector('[data-log]').addEventListener('click', (e) => {
    if (e.target.closest('[data-act=more]')) load(el, true);
  });
  load(el, false);
}

async function load(el, more) {
  const box = el.querySelector('[data-log]');
  const mine = ++seq;
  const params = new URLSearchParams({ limit: String(PAGE) });
  if (filter.user) params.set('user', filter.user);
  if (filter.property) params.set('property_id', filter.property);
  if (more && list.items.length) params.set('before', String(list.items[list.items.length - 1].id));
  const btn = box.querySelector('[data-act=more]');
  if (btn) btn.disabled = true;
  try {
    const res = await api.get(`/api/activity?${params}`);
    if (mine !== seq || !box.isConnected) return;
    list.items = more ? list.items.concat(res.items) : res.items;
    list.more = res.more;
    box.innerHTML = listHTML();
  } catch (err) {
    if (mine !== seq || !box.isConnected) return;
    box.innerHTML = `<p class="empty due-text">${esc(err.message)}</p>`;
  }
}

function dayLabel(day) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === todayISO()) return 'Hôm nay';
  if (day === localISO(yesterday)) return 'Hôm qua';
  return longDate(day);
}

function itemHTML(x) {
  const house = multi() && x.property_id ? property(x.property_id) : null;
  const removed = x.action === 'xoa';
  return `
    <li class="log-item${removed ? ' is-removed' : ''}">
      <span class="log-time num">${esc(x.at.slice(11, 16))}</span>
      <span class="log-icon${removed ? ' due-text' : ''}">${icon(removed ? 'trash' : ICON[x.entity] || 'info')}</span>
      <div class="log-body">
        <div class="log-text">${esc(x.summary)}</div>
        <div class="log-meta">
          <span class="log-actor${x.user_id == null ? '' : ' is-manager'}">${esc(x.actor || 'Chủ nhà')}</span>
          ${house ? `<span class="log-house">${houseTag(house)}${esc(house.name)}</span>` : ''}
        </div>
      </div>
    </li>`;
}

function listHTML() {
  if (!list.items.length) {
    const filtered = filter.user || filter.property;
    return `<div class="empty"><strong>${filtered ? 'Không có việc nào khớp bộ lọc' : 'Chưa có hoạt động nào'}</strong>
      <p>${filtered ? 'Thử chọn "Mọi người" hoặc "Mọi nhà".' : 'Các việc như thu tiền, lập hoá đơn, sửa hay xoá sẽ được ghi lại ở đây.'}</p></div>`;
  }
  const days = [];
  for (const x of list.items) {
    const day = x.at.slice(0, 10);
    if (!days.length || days[days.length - 1].day !== day) days.push({ day, items: [] });
    days[days.length - 1].items.push(x);
  }
  return `
    ${days.map((g) => `
      <section class="log-day" aria-label="${esc(dayLabel(g.day))}">
        <h2 class="log-day-title">${esc(dayLabel(g.day))}</h2>
        <ul class="log-list">${g.items.map(itemHTML).join('')}</ul>
      </section>`).join('')}
    ${list.more ? '<div class="log-more"><button type="button" class="btn" data-act="more">Xem các việc cũ hơn</button></div>' : ''}`;
}
