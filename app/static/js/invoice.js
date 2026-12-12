// Hoá đơn: xem / in / ảnh / sao chép, lập & sửa hoá đơn, thu tiền.
import { api } from './api.js';
import { asciiNote, drawQr, qrSvg, vietQrPayload } from './qr.js';
import {
  S, STATUS, defaultFees, hasPeople, invoice as getInvoice, invoiceOccupants, invoicePayments, isOwner, mainTenant, multi,
  paidDate, personName, previousReadings, refresh, room, roomLabel, roomProp, roomSettings, roomTenants, showHouse, tenant,
  transferNote,
} from './store.js';
import {
  choiceBox, confirmBox, copyText, downloadBlob, handleSubmit, icon, modal, showError, toast,
} from './ui.js';
import {
  bindMoneyInputs, daysBetween, esc, fmtDate, money, moneyWords, num, parseMoney, parseReading, periodLabel,
  todayISO, vnd, noAccent,
} from './util.js';

const usage = (o, n) => (o === null || o === undefined || n === null || n === undefined ? null : n - o);

/** Các dòng khoản mục của hoá đơn (dùng chung cho HTML, ảnh, văn bản). */
export function invoiceLines(inv) {
  const lines = [];
  lines.push({
    label: 'Tiền thuê phòng',
    detail: [inv.rent_note || `Giá thuê tháng ${periodLabel(inv.period)}`],
    amount: inv.rent,
  });
  const eu = usage(inv.elec_old, inv.elec_new);
  if (eu !== null || inv.elec_amount) {
    lines.push({
      label: 'Tiền điện',
      detail: eu === null ? [] : [
        `Số mới ${num(inv.elec_new)} − số cũ ${num(inv.elec_old)}`,
        `${num(eu)} kWh × ${money(inv.elec_price)} đ/kWh`,
      ],
      amount: inv.elec_amount,
    });
  }
  const wu = usage(inv.water_old, inv.water_new);
  if (wu !== null || inv.water_amount) {
    lines.push({
      label: 'Tiền nước',
      detail: wu === null ? [] : [
        `Số mới ${num(inv.water_new)} − số cũ ${num(inv.water_old)}`,
        `${num(wu)} m³ × ${money(inv.water_price)} đ/m³`,
      ],
      amount: inv.water_amount,
    });
  }
  for (const f of inv.fees || []) lines.push({ label: f.name, detail: f.detail ? [f.detail] : [], amount: f.amount });
  if (inv.adjust) {
    lines.push({ label: inv.adjust < 0 ? 'Giảm trừ' : 'Phụ thu', detail: inv.adjust_note ? [inv.adjust_note] : [], amount: inv.adjust });
  }
  if (inv.rounding) lines.push({ label: 'Làm tròn', detail: [], amount: inv.rounding });
  return lines;
}

const lastPaymentDate = paidDate;

/** Mô tả lần thu được chia cho nhiều kỳ, VD "Lần thu 4.230.000 đ, gồm cả 2.217.500 đ trả kỳ 11/2026". */
function splitNote(p, invId) {
  if (p.applied === p.amount) return '';
  const parts = (p.allocs || [])
    .filter(([iid]) => iid !== invId)
    .map(([iid, amt]) => `${vnd(amt)} trả kỳ ${periodLabel(getInvoice(iid)?.period || '')}`);
  if (p.unapplied > 0) parts.push(`${vnd(p.unapplied)} còn dư, sẽ trừ vào hoá đơn sau`);
  return `Lần thu ${vnd(p.amount)}${parts.length ? `, gồm cả ${parts.join(', ')}` : ''}`;
}

/** Tài khoản nhận tiền của nhà chứa phòng. */
function bankInfo(inv) {
  const b = roomSettings(inv.room_id).bank || {};
  return { ...b, ready: Boolean(b.account && b.bin) };
}

/** Cài đặt hoá đơn và thông tin nhà của phòng (mỗi nhà có tên, địa chỉ, lời nhắn riêng). */
function houseOf(inv) {
  const p = roomProp(inv.room_id) || {};
  return { prop: p, inv: roomSettings(inv.room_id).invoice || {} };
}

/** Phiếu hoá đơn dạng HTML. */
export function receiptHTML(inv, { forPrint = false } = {}) {
  const { prop, inv: cfg } = houseOf(inv);
  const r = room(inv.room_id);
  const t = tenant(inv.tenant_id);
  const bank = bankInfo(inv);
  const showQr = cfg.show_qr !== false;
  const paid = inv.due <= 0;
  const people = invoiceOccupants(inv.room_id, inv.tenant_id, inv.period);
  const lines = invoiceLines(inv);
  const noteText = inv.note && inv.note !== inv.rent_note ? inv.note : '';
  const footer = cfg.footer || '';
  const contact = [prop.address, prop.phone ? `ĐT: ${prop.phone}` : ''].filter(Boolean).join(' – ');
  const qrNote = transferNote(inv);
  let bankBlock = '';
  if (!paid && (bank.account || bank.holder)) {
    const qr = bank.ready && showQr
      ? `<div class="qr">${qrSvg(vietQrPayload({ bin: bank.bin, account: bank.account, amount: inv.due, note: qrNote }), { px: 132, label: 'Mã QR chuyển khoản' })}</div>`
      : '';
    bankBlock = `
      <div class="receipt-bank">
        ${qr}
        <dl>
          ${bank.bank_name ? `<dt>Ngân hàng</dt><dd>${esc(bank.bank_name)}</dd>` : ''}
          ${bank.account ? `<dt>Số tài khoản</dt><dd>${esc(bank.account)}</dd>` : ''}
          ${bank.holder ? `<dt>Chủ tài khoản</dt><dd>${esc(bank.holder)}</dd>` : ''}
          <dt>Số tiền</dt><dd>${vnd(inv.due)}</dd>
          <dt>Nội dung</dt><dd>${esc(asciiNote(qrNote))}</dd>
        </dl>
      </div>`;
  } else if (!paid && !forPrint) {
    bankBlock = `<p class="receipt-note no-print">Thêm số tài khoản ngân hàng trong <a href="#/cai-dat">Cài đặt</a> để hoá đơn có mã QR chuyển khoản.</p>`;
  }
  const summary = paid
    ? `<div class="grand"><span>TỔNG CỘNG</span><span>${vnd(inv.total)}</span></div>`
    : `
      ${inv.prev_debt > 0 || inv.paid > 0 ? `<div><span>Cộng tiền tháng này</span><span>${vnd(inv.total)}</span></div>` : ''}
      ${inv.prev_debt > 0 ? `<div><span>Nợ các kỳ trước</span><span>${vnd(inv.prev_debt)}</span></div>` : ''}
      ${inv.paid > 0 ? `<div><span>Đã thanh toán</span><span>−${vnd(inv.paid)}</span></div>` : ''}
      <div class="grand"><span>TỔNG CỘNG PHẢI THANH TOÁN</span><span>${vnd(inv.due)}</span></div>`;
  const words = moneyWords(paid ? inv.total : inv.due);
  const payDate = lastPaymentDate(inv);
  return `
    <article class="receipt">
      <header class="receipt-head">
        <div class="receipt-prop">${esc(prop.name || 'Nhà trọ')}</div>
        ${contact ? `<div class="receipt-addr">${esc(contact)}</div>` : ''}
        <h3 class="receipt-title">HOÁ ĐƠN TIỀN PHÒNG</h3>
        <div class="receipt-period">Tháng ${periodLabel(inv.period)}</div>
      </header>
      ${paid ? `<div class="stamp big" aria-label="Đã thu">Đã thu${payDate ? `<small>${fmtDate(payDate)}</small>` : ''}</div>` : ''}
      <div class="receipt-meta">
        <div><span>Phòng:</span><b>${esc(r ? (r.name && r.name !== r.code ? `${r.name} (${r.code})` : r.code) : '')}</b></div>
        <div><span>Ngày lập:</span><b>${fmtDate(inv.issue_date)}</b></div>
        <div><span>Người thuê:</span><b>${esc(t?.name || inv.tenant_name || '—')}</b></div>
        ${people ? `<div><span>Số người ở:</span><b>${people}</b></div>` : ''}
      </div>
      <table class="receipt-table">
        <thead><tr><th>Khoản mục</th><th>Chi tiết</th><th class="amt">Số tiền (đ)</th></tr></thead>
        <tbody>
          ${lines.map((l) => `<tr><td class="item">${esc(l.label)}</td><td class="detail">${l.detail.map(esc).join('<br>')}</td><td class="amt">${money(l.amount)}</td></tr>`).join('')}
        </tbody>
      </table>
      <div class="receipt-sum">${summary}</div>
      <div class="receipt-words">Bằng chữ: ${esc(words)}</div>
      ${bankBlock}
      ${noteText ? `<p class="receipt-note">Ghi chú: ${esc(noteText)}</p>` : ''}
      ${footer && !paid ? `<p class="receipt-foot">${esc(footer)}</p>` : ''}
    </article>`;
}

/** Nội dung hoá đơn dạng chữ để dán vào Zalo/Messenger. */
export function invoiceText(inv) {
  const { prop, inv: cfg } = houseOf(inv);
  const r = room(inv.room_id);
  const bank = bankInfo(inv);
  const out = [];
  out.push(`HOÁ ĐƠN TIỀN PHÒNG THÁNG ${periodLabel(inv.period)}`);
  out.push(`${prop.name || ''} – Phòng ${r?.code || ''}`.trim());
  for (const l of invoiceLines(inv)) {
    const detail = l.detail.length ? ` (${l.detail.join('; ')})` : '';
    out.push(`- ${l.label}${detail}: ${money(l.amount)}đ`);
  }
  if (inv.due > 0) {
    if (inv.prev_debt > 0 || inv.paid > 0) out.push(`Cộng tháng này: ${money(inv.total)}đ`);
    if (inv.prev_debt > 0) out.push(`Nợ các kỳ trước: ${money(inv.prev_debt)}đ`);
    if (inv.paid > 0) out.push(`Đã thanh toán: ${money(inv.paid)}đ`);
    out.push(`TỔNG CỘNG PHẢI THANH TOÁN: ${money(inv.due)}đ`);
    if (bank.account) {
      out.push('');
      out.push(`Chuyển khoản: ${bank.account}${bank.bank_name ? ` – ${bank.bank_name}` : ''}`);
      if (bank.holder) out.push(`Chủ TK: ${bank.holder}`);
      out.push(`Nội dung: ${asciiNote(transferNote(inv))}`);
    }
  } else {
    out.push(`TỔNG CỘNG: ${money(inv.total)}đ – ĐÃ THANH TOÁN. Xin cảm ơn!`);
  }
  const footer = cfg.footer;
  if (footer && inv.due > 0) out.push(footer);
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Ảnh hoá đơn (vẽ bằng canvas)
// ---------------------------------------------------------------------------
const SANS = '"Avenir Next", Avenir, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
const INK = '#1d2545', INK2 = '#565e74', RULE = '#c5cdc2', STAMP = '#6b3fa6';

function wrap(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export async function invoiceCanvas(inv) {
  if (document.fonts?.ready) await document.fonts.ready;
  const { prop, inv: cfg } = houseOf(inv);
  const r = room(inv.room_id);
  const t = tenant(inv.tenant_id);
  const bank = bankInfo(inv);
  const paid = inv.due <= 0;
  const people = invoiceOccupants(inv.room_id, inv.tenant_id, inv.period);
  const W = 760, P = 40, scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = 2600 * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, 2600);
  ctx.textBaseline = 'alphabetic';
  let y = 46;
  const text = (s, x, yy, font, color = INK, align = 'left') => {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, yy);
  };
  const hr = (yy, width = 1, dash = null, color = INK) => {
    ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width;
    if (dash) ctx.setLineDash(dash);
    ctx.beginPath(); ctx.moveTo(P, yy); ctx.lineTo(W - P, yy); ctx.stroke(); ctx.restore();
  };
  text(prop.name || 'Nhà trọ', W / 2, y, `600 18px ${SANS}`, INK, 'center');
  const contact = [prop.address, prop.phone ? `ĐT: ${prop.phone}` : ''].filter(Boolean).join(' – ');
  if (contact) { y += 22; text(contact, W / 2, y, `14px ${SANS}`, INK2, 'center'); }
  y += 44; text('HOÁ ĐƠN TIỀN PHÒNG', W / 2, y, `700 32px ${SERIF}`, INK, 'center');
  y += 26; text(`Tháng ${periodLabel(inv.period)}`, W / 2, y, `15px ${SANS}`, INK2, 'center');
  y += 18; hr(y, 1.5);
  const meta = [
    ['Phòng:', r ? (r.name && r.name !== r.code ? `${r.name} (${r.code})` : r.code) : ''],
    ['Ngày lập:', fmtDate(inv.issue_date)],
    ['Người thuê:', t?.name || inv.tenant_name || '—'],
    ['Số người ở:', people ? String(people) : ''],
  ];
  y += 28;
  meta.forEach(([k, v], i) => {
    if (!v) return;
    const x = i % 2 === 0 ? P : W / 2 + 10;
    const yy = y + Math.floor(i / 2) * 24;
    ctx.font = `15px ${SANS}`;
    const kw = ctx.measureText(k).width;
    text(k, x, yy, `15px ${SANS}`, INK2);
    text(v, x + kw + 6, yy, `600 15px ${SANS}`, INK);
  });
  y += 24 + 30;
  const colDetail = P + 170, colAmt = W - P;
  text('Khoản mục', P, y, `13px ${SANS}`, INK2);
  text('Chi tiết', colDetail, y, `13px ${SANS}`, INK2);
  text('Số tiền (đ)', colAmt, y, `13px ${SANS}`, INK2, 'right');
  y += 10; hr(y, 1, null, RULE);
  for (const l of invoiceLines(inv)) {
    y += 24;
    text(l.label, P, y, `500 15px ${SANS}`, INK);
    text(money(l.amount), colAmt, y, `600 15px ${SANS}`, INK, 'right');
    ctx.font = `14px ${SANS}`;
    const detailLines = l.detail.flatMap((dl) => wrap(ctx, dl, colAmt - colDetail - 110));
    detailLines.forEach((dl, i) => text(dl, colDetail, y + i * 19, `14px ${SANS}`, INK2));
    y += Math.max(0, detailLines.length - 1) * 19 + 12;
    hr(y, 1, [2, 3], '#a3abbb');
  }
  const sumRow = (label, value, bold = false) => {
    y += bold ? 34 : 24;
    text(label, P, y, bold ? `700 16px ${SANS}` : `15px ${SANS}`, INK);
    text(value, colAmt, y, bold ? `700 21px ${SANS}` : `15px ${SANS}`, INK, 'right');
  };
  y += 6;
  if (paid) {
    y += 10; hr(y, 1.5);
    sumRow('TỔNG CỘNG', vnd(inv.total), true);
  } else {
    if (inv.prev_debt > 0 || inv.paid > 0) sumRow('Cộng tiền tháng này', vnd(inv.total));
    if (inv.prev_debt > 0) sumRow('Nợ các kỳ trước', vnd(inv.prev_debt));
    if (inv.paid > 0) sumRow('Đã thanh toán', `−${vnd(inv.paid)}`);
    y += 14; hr(y, 1.5);
    sumRow('TỔNG CỘNG PHẢI THANH TOÁN', vnd(inv.due), true);
  }
  y += 24;
  ctx.font = `italic 14px ${SANS}`;
  wrap(ctx, `Bằng chữ: ${moneyWords(paid ? inv.total : inv.due)}`, W - 2 * P).forEach((wl, i) => text(wl, colAmt, y + i * 19, `italic 14px ${SANS}`, INK2, 'right'));
  y += 12;
  if (!paid && (bank.account || bank.holder)) {
    y += 18;
    const showQr = bank.ready && cfg.show_qr !== false;
    const boxH = showQr ? 196 : 130;
    ctx.fillStyle = '#f5f7f3';
    ctx.fillRect(P, y, W - 2 * P, boxH);
    let tx = P + 20;
    if (showQr) {
      drawQr(ctx, vietQrPayload({ bin: bank.bin, account: bank.account, amount: inv.due, note: transferNote(inv) }), P + 16, y + 16, 164);
      tx = P + 200;
    }
    const rows = [
      ['Ngân hàng', bank.bank_name], ['Số tài khoản', bank.account], ['Chủ tài khoản', bank.holder],
      ['Số tiền', vnd(inv.due)], ['Nội dung', asciiNote(transferNote(inv))],
    ].filter((row) => row[1]);
    let ty = y + (boxH - rows.length * 26) / 2 + 18;
    for (const [k, v] of rows) {
      text(k, tx, ty, `14px ${SANS}`, INK2);
      ctx.font = `600 15px ${SANS}`;
      const vLines = wrap(ctx, v, W - P - 20 - (tx + 110));
      vLines.forEach((vl, i) => text(vl, tx + 110, ty + i * 19, `600 15px ${SANS}`, INK));
      ty += 26 + (vLines.length - 1) * 19;
    }
    y += boxH;
  }
  const noteText = inv.note && inv.note !== inv.rent_note ? inv.note : '';
  if (noteText) {
    y += 28;
    ctx.font = `14px ${SANS}`;
    wrap(ctx, `Ghi chú: ${noteText}`, W - 2 * P).forEach((nl, i) => text(nl, P, y + i * 19, `14px ${SANS}`, INK2));
  }
  const footer = cfg.footer;
  if (footer && !paid) {
    y += 34;
    ctx.font = `italic 14px ${SANS}`;
    wrap(ctx, footer, W - 2 * P).forEach((fl, i) => text(fl, W / 2, y + i * 19, `italic 14px ${SANS}`, INK2, 'center'));
  }
  if (paid) {
    ctx.save();
    ctx.translate(W - P - 110, 250);
    ctx.rotate(-9 * Math.PI / 180);
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = STAMP; ctx.fillStyle = STAMP;
    ctx.lineWidth = 3.5; ctx.strokeRect(-92, -38, 184, 76);
    ctx.lineWidth = 1.5; ctx.strokeRect(-85, -31, 170, 62);
    text('ĐÃ THU', 0, 4, `700 30px "Avenir Next Condensed", "Arial Narrow", ${SANS}`, STAMP, 'center');
    const pd = lastPaymentDate(inv);
    if (pd) text(fmtDate(pd), 0, 24, `600 13px ${SANS}`, STAMP, 'center');
    ctx.restore();
  }
  const height = Math.ceil(y + 40);
  const out = document.createElement('canvas');
  out.width = W * scale;
  out.height = height * scale;
  out.getContext('2d').drawImage(canvas, 0, 0);
  return out;
}

function imageName(inv) {
  const r = room(inv.room_id);
  const house = multi() ? `${roomProp(inv.room_id)?.code || ''}-` : '';
  return `hoa-don-${noAccent(`${house}${r?.code || 'phong'}`).replace(/[^A-Za-z0-9-]/g, '')}-${inv.period}.png`;
}

/** Ảnh hoá đơn dạng file PNG, để chia sẻ hoặc lưu. */
async function imageFile(inv) {
  const canvas = await invoiceCanvas(inv);
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
  return new File([blob], imageName(inv), { type: 'image/png' });
}

/** Máy có bảng chia sẻ (điện thoại, Safari/Chrome trên Mac...) gửi được ảnh qua Zalo, Messenger... */
const canShareFiles = () => {
  if (!navigator.share || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] });
  } catch { return false; }
};

/** Một dòng tóm tắt đi kèm ảnh khi chia sẻ. */
function shareCaption(inv) {
  const label = roomLabel(inv.room_id);
  const head = `Hoá đơn tiền phòng ${label} tháng ${periodLabel(inv.period)}`;
  if (inv.due <= 0) return `${head}: đã thanh toán đủ. Xin cảm ơn!`;
  const bank = bankInfo(inv);
  const note = bank.account ? ` Nội dung chuyển khoản: ${asciiNote(transferNote(inv))}` : '';
  return `${head}: cần thanh toán ${money(inv.due)}đ.${note}`;
}

/**
 * Chia sẻ ảnh hoá đơn qua bảng chia sẻ của máy. `pending` là ảnh đã vẽ sẵn lúc mở hoá đơn,
 * để bảng chia sẻ hiện ngay khi bấm (Safari chỉ cho mở bảng chia sẻ ngay sau khi bấm).
 */
async function shareImage(inv, pending) {
  const file = await pending;
  try {
    await navigator.share({ files: [file], title: 'Hoá đơn tiền phòng', text: shareCaption(inv) });
  } catch (e) {
    if (e.name === 'AbortError') return; // người dùng đóng bảng chia sẻ
    if (e.name === 'NotAllowedError') { toast('Ảnh hoá đơn đã sẵn sàng, bấm Chia sẻ lần nữa.'); return; }
    throw e;
  }
}

async function saveImage(inv, pending) {
  const file = await pending;
  downloadBlob(file, file.name);
  toast('Đã lưu ảnh hoá đơn vào thư mục Tải về.');
}

async function copyImage(inv, pending) {
  // Safari cần gọi clipboard.write ngay khi bấm, nên đưa vào lời hứa của ảnh thay vì chờ ảnh xong.
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pending.then((f) => f) })]);
  toast('Đã sao chép ảnh hoá đơn — dán (⌘V) vào Zalo để gửi.');
}

// ---------------------------------------------------------------------------
// In hoá đơn
// ---------------------------------------------------------------------------
export function printInvoices(list) {
  const root = document.getElementById('print-root');
  root.innerHTML = list.map((inv) => receiptHTML(inv, { forPrint: true })).join('');
  const clear = () => { root.innerHTML = ''; window.removeEventListener('afterprint', clear); };
  window.addEventListener('afterprint', clear);
  setTimeout(() => window.print(), 60);
}

// ---------------------------------------------------------------------------
// Xem hoá đơn
// ---------------------------------------------------------------------------
export function openInvoice(id) {
  const inv = getInvoice(id);
  if (!inv) { toast('Không tìm thấy hoá đơn.', 'error'); return; }
  const pays = invoicePayments(inv.id);
  const st = STATUS[inv.status];
  const canCopyImage = window.isSecureContext && navigator.clipboard?.write && window.ClipboardItem;
  const share = canShareFiles();
  // Vẽ sẵn ảnh hoá đơn trong lúc người dùng xem, để bấm Chia sẻ / Lưu ảnh là có ngay.
  let pending = null;
  const imageReady = () => {
    if (!pending) pending = imageFile(inv);
    return pending;
  };
  setTimeout(() => imageReady().catch(() => { pending = null; }), 300);
  const label = multi() ? `${roomProp(inv.room_id)?.code || ''} ${room(inv.room_id)?.code || ''}`.trim() : room(inv.room_id)?.code || '';
  const m = modal({
    title: `Hoá đơn ${label} – tháng ${periodLabel(inv.period)}`,
    size: 'wide',
    body: `
      <div class="toolbar" style="margin-bottom:12px">
        <span class="chip ${st.cls}">${st.label}</span>
        ${inv.due > 0 ? `<span class="muted">Còn phải thu <b class="due-text">${vnd(inv.due)}</b></span>` : ''}
        <span class="spacer"></span>
        ${inv.due > 0 ? `<button class="btn stamp-btn" data-act="pay">${icon('cash')}Thu tiền</button>` : ''}
      </div>
      <div class="receipt-wrap">${receiptHTML(inv)}</div>
      <div class="inv-actions">
        ${share ? `<button class="btn primary" data-act="share">${icon('share')}Chia sẻ</button>`
    : `<button class="btn" data-act="image">${icon('image')}Lưu ảnh</button>`}
        ${canCopyImage ? `<button class="btn" data-act="copy-image">${icon('copy')}Sao chép ảnh</button>` : ''}
        <button class="btn" data-act="copy-text">${icon('copy')}Sao chép chữ</button>
        <button class="btn" data-act="edit">${icon('edit')}Sửa</button>
        ${isOwner() ? `<button class="btn danger" data-act="delete">${icon('trash')}Xoá</button>` : ''}
      </div>
      <div class="pay-list">
        <h4>Lịch sử thu tiền</h4>
        ${pays.length ? `
          <div class="sheet scroll-x"><table class="table">
            <thead><tr><th>Ngày</th><th>Hình thức</th><th>Ghi chú</th><th class="num">Số tiền</th>${isOwner() ? '<th></th>' : ''}</tr></thead>
            <tbody>${pays.map((p) => `
              <tr><td>${fmtDate(p.date)}</td><td>${esc(p.method || '—')}${hasPeople() ? `<div class="hint">${esc(personName(p.created_by))} thu</div>` : ''}</td><td>${esc(p.note)}${splitNote(p, inv.id) ? `<div class="hint">${esc(splitNote(p, inv.id))}</div>` : ''}</td><td class="num">${vnd(p.applied)}</td>
              ${isOwner() ? `<td class="act"><button class="btn ghost sm icon" data-del-pay="${p.id}" aria-label="Xoá lần thu này">${icon('trash')}</button></td>` : ''}</tr>`).join('')}
            </tbody></table></div>` : '<p class="muted">Chưa thu lần nào cho hoá đơn này.</p>'}
      </div>`,
  });
  m.el.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    try {
      if (btn.dataset.delPay) {
        const p = pays.find((x) => String(x.id) === btn.dataset.delPay);
        const shared = p && p.applied !== p.amount ? ' Lần thu này cũng được trừ vào kỳ khác, các hoá đơn đó sẽ quay lại trạng thái còn nợ.' : '';
        const ok = await confirmBox({ title: 'Xoá lần thu tiền?', message: `Lần thu ${p ? esc(vnd(p.amount)) : ''} sẽ bị xoá khỏi hoá đơn và sổ thu chi.${shared}`, ok: 'Xoá', danger: true });
        if (!ok) return;
        await api.del(`/api/payments/${btn.dataset.delPay}`);
        await refresh();
        m.close();
        openInvoice(id);
        toast('Đã xoá lần thu tiền.');
        return;
      }
      switch (btn.dataset.act) {
        case 'pay': m.close(); openPayment(id); break;
        case 'share': await shareImage(inv, imageReady()); break;
        case 'image': await saveImage(inv, imageReady()); break;
        case 'copy-image': await copyImage(inv, imageReady()); break;
        case 'copy-text': await copyText(invoiceText(inv)); toast('Đã sao chép nội dung hoá đơn.'); break;
        case 'edit': m.close(); openInvoiceForm({ invoice: inv }); break;
        case 'delete': await deleteInvoice(inv, m); break;
        default:
      }
    } catch (err) { showError(err); }
  });
}

async function deleteInvoice(inv, m) {
  const ok = await confirmBox({
    title: 'Xoá hoá đơn?',
    message: `Hoá đơn phòng ${esc(roomLabel(inv.room_id))} tháng ${periodLabel(inv.period)} sẽ bị xoá vĩnh viễn.`,
    ok: 'Xoá hoá đơn', danger: true,
  });
  if (!ok) return;
  try {
    await api.del(`/api/invoices/${inv.id}`);
  } catch (err) {
    if (err.data?.code !== 'has_payments') throw err;
    // Một lần thu có thể đã trả cho cả kỳ khác, nên mặc định giữ lại tiền cho người thuê.
    const how = await choiceBox({
      title: 'Hoá đơn đã có tiền thu',
      message: `Hoá đơn này đã ghi ${err.data.count} lần thu, tổng <b>${esc(vnd(err.data.amount))}</b>.<br><br>`
        + '<b>Giữ lại tiền đã thu</b>: số tiền vẫn tính là khách đã trả, tự trừ vào hoá đơn khác hoặc thành tiền trả trước.<br>'
        + '<b>Xoá cả tiền đã thu</b>: chỉ chọn khi lần thu đó cũng ghi nhầm.',
      choices: [
        { label: 'Xoá cả tiền đã thu', kind: 'danger', value: 'delete' },
        { label: 'Giữ lại tiền đã thu', kind: 'primary', value: 'keep' },
      ],
    });
    if (!how) return;
    await api.del(`/api/invoices/${inv.id}?${how === 'keep' ? 'keep_payments=1' : 'with_payments=1'}`);
  }
  m.close();
  await refresh();
  toast('Đã xoá hoá đơn.');
}

// ---------------------------------------------------------------------------
// Thu tiền
// ---------------------------------------------------------------------------
export function openPayment(id) {
  const inv = getInvoice(id);
  if (!inv) return;
  const r = room(inv.room_id);
  const due = Math.max(inv.due, 0);
  const m = modal({
    title: `Thu tiền phòng ${r ? roomLabel(r) : ''}`,
    size: 'narrow',
    body: `
      <form id="pay-form" novalidate>
        <dl class="kv" style="margin:0 0 16px">
          <dt>Hoá đơn tháng ${periodLabel(inv.period)} còn lại</dt><dd>${vnd(inv.remaining)}</dd>
          ${inv.prev_debt > 0 ? `<dt>Nợ các kỳ trước</dt><dd>${vnd(inv.prev_debt)}</dd>` : ''}
          <dt>Tổng cần thu</dt><dd class="due-text">${vnd(due)}</dd>
        </dl>
        <div class="form-grid">
          <div class="field full">
            <label for="pay-amount" class="req">Số tiền thu</label>
            <div class="input-wrap"><input id="pay-amount" name="amount" class="input num" data-money value="${due ? money(due) : ''}" autofocus><span class="suffix">đ</span></div>
          </div>
          <div class="field"><label for="pay-date" class="req">Ngày thu</label><input id="pay-date" type="date" name="date" class="input" value="${todayISO()}"></div>
          <div class="field"><label for="pay-method">Hình thức</label>
            <select id="pay-method" name="method" class="input"><option>Tiền mặt</option><option>Chuyển khoản</option><option>Khác</option></select></div>
          <div class="field full"><label for="pay-note">Ghi chú</label><input id="pay-note" name="note" class="input" placeholder="Không bắt buộc"></div>
          <label class="check full" id="waive-row" hidden><input type="checkbox" name="waive_rest"><span id="waive-text"></span></label>
        </div>
        <p class="form-error"></p>
      </form>`,
    foot: `<button type="button" class="btn" data-close>Huỷ</button><button type="submit" form="pay-form" class="btn stamp-btn">${icon('check')}Xác nhận đã thu</button>`,
  });
  const form = m.el.querySelector('#pay-form');
  bindMoneyInputs(form);
  const amountInput = form.querySelector('#pay-amount');
  const waiveRow = form.querySelector('#waive-row');
  const updateWaive = () => {
    const amount = parseMoney(amountInput.value) || 0;
    const gap = due - amount;
    waiveRow.hidden = !(amount > 0 && gap > 0 && gap <= inv.total);
    form.querySelector('#waive-text').textContent = `Miễn ${vnd(gap)} còn thiếu (ghi nhận là giảm trừ, không tính nợ)`;
  };
  amountInput.addEventListener('input', updateWaive);
  updateWaive();
  handleSubmit(form, m.el.querySelector('button[type=submit]'), async () => {
    const amount = parseMoney(amountInput.value);
    if (!amount || amount <= 0) throw new Error('Vui lòng nhập số tiền thu.');
    const date = form.date.value;
    if (!date) throw new Error('Vui lòng chọn ngày thu.');
    if (amount > due && due > 0) {
      const ok = await confirmBox({ title: 'Thu nhiều hơn số cần thu', message: `Khách trả dư ${vnd(amount - due)}. Phần dư sẽ được trừ vào hoá đơn kỳ sau. Tiếp tục?`, ok: 'Tiếp tục' });
      if (!ok) return;
    }
    const waive = form.waive_rest?.checked && !waiveRow.hidden ? due - amount : 0;
    await api.post('/api/payments', {
      invoice_id: inv.id, amount, date, method: form.method.value, note: form.note.value.trim(), waive,
    });
    m.close();
    await refresh();
    toast(`Đã thu ${vnd(amount)} của phòng ${r ? roomLabel(r) : ''}.`);
    openInvoice(id);
  });
}

// ---------------------------------------------------------------------------
// Lập / sửa hoá đơn
// ---------------------------------------------------------------------------
/** Cách làm tròn tổng tiền theo cài đặt của nhà chứa phòng. */
function roundMode(roomId) {
  return roomSettings(roomId).invoice?.rounding || 'none';
}
function applyRounding(amount, mode) {
  if (mode === 'down1000') return Math.floor(amount / 1000) * 1000;
  if (mode === 'up1000') return Math.ceil(amount / 1000) * 1000;
  if (mode === 'nearest1000') return Math.floor(amount / 1000 + 0.5) * 1000;
  return amount;
}
const halfUp = (x) => Math.floor(x + 0.5);

export function computeTotal(v) {
  const eu = usage(v.elec_old, v.elec_new);
  const wu = usage(v.water_old, v.water_new);
  const elec = eu === null || Number.isNaN(eu) ? 0 : halfUp(Math.max(eu, 0) * (v.elec_price || 0));
  const water = wu === null || Number.isNaN(wu) ? 0 : halfUp(Math.max(wu, 0) * (v.water_price || 0));
  const fees = (v.fees || []).reduce((s, f) => s + (Number(f.amount) || 0), 0);
  const subtotal = (v.rent || 0) + elec + water + fees + (v.adjust || 0);
  const total = applyRounding(subtotal, roundMode(v.room_id));
  return { elec, water, fees, subtotal, rounding: total - subtotal, total, eu, wu };
}

function feeRow(f = { name: '', amount: '' }) {
  return `
    <div class="svc-row" data-fee>
      <input class="input" name="fee_name" placeholder="Tên khoản (VD: Internet)" value="${esc(f.name)}" aria-label="Tên khoản">
      <div class="input-wrap"><input class="input num" name="fee_amount" data-money data-negative value="${f.amount === '' || f.amount === null ? '' : money(f.amount)}" aria-label="Số tiền"><span class="suffix">đ</span></div>
      <input class="input" name="fee_detail" placeholder="Ghi chú" value="${esc(f.detail || '')}" aria-label="Ghi chú khoản">
      <button type="button" class="btn ghost icon" data-remove-fee aria-label="Bỏ khoản này">${icon('x')}</button>
    </div>`;
}

export function openInvoiceForm({ invoice: inv = null, roomId = null, tenantId = null, period = null } = {}) {
  const d = S();
  const editing = Boolean(inv);
  const rid = inv?.room_id ?? roomId ?? d.rooms.find((r) => r.status === 'occupied')?.id ?? d.rooms[0]?.id;
  if (!rid) { toast('Hãy thêm phòng trước khi lập hoá đơn.', 'error'); return; }
  const per = inv?.period ?? period ?? todayISO().slice(0, 7);
  const prices = roomSettings(rid).prices || {};
  const tid = inv ? inv.tenant_id : (tenantId ?? mainTenant(rid)?.id ?? null);
  const prev = previousReadings(rid, per, inv);
  const v = inv ? { ...inv, fees: inv.fees.map((f) => ({ ...f })) } : {
    room_id: rid, tenant_id: tid, period: per, issue_date: todayISO(),
    elec_old: prev.elec, elec_new: null, elec_price: prices.electricity ?? 0,
    water_old: prev.water, water_new: null, water_price: prices.water ?? 0,
    rent: room(rid)?.rent ?? 0, rent_note: '', fees: defaultFees(rid, invoiceOccupants(rid, tid, per)), adjust: 0, adjust_note: '', note: '',
  };
  const [py, pm] = v.period.split('-').map(Number);
  const years = Array.from({ length: 6 }, (_, i) => py - 3 + i);
  const roomOpt = (r) => `<option value="${r.id}" ${r.id === v.room_id ? 'selected' : ''}>${esc(r.code)}${r.name && r.name !== r.code ? ` – ${esc(r.name)}` : ''}${r.status === 'vacant' ? ' (trống)' : ''}</option>`;
  const formRooms = d.rooms.some((r) => r.id === v.room_id) ? d.rooms : [...d.rooms, room(v.room_id)].filter(Boolean);
  const roomOptions = showHouse()
    ? d.properties.map((p) => {
      const list = formRooms.filter((r) => r.property_id === p.id);
      return list.length ? `<optgroup label="${esc(p.name)}">${list.map(roomOpt).join('')}</optgroup>` : '';
    }).join('')
    : formRooms.map(roomOpt).join('');
  const tenantOptions = (roomIdValue, selected) => {
    const list = d.tenants.filter((t) => t.room_id === roomIdValue || t.id === selected);
    const opts = list.map((t) => `<option value="${t.id}" ${t.id === selected ? 'selected' : ''}>${esc(t.name)}${t.status === 'left' ? ' (đã trả phòng)' : ''}</option>`);
    return `<option value="">— Không gắn người thuê —</option>${opts.join('')}`;
  };
  const m = modal({
    title: editing ? `Sửa hoá đơn ${roomLabel(v.room_id)} – tháng ${periodLabel(v.period)}` : 'Lập hoá đơn',
    size: 'wide',
    dismissable: false,
    body: `
      <form id="inv-form" novalidate>
        <fieldset class="fieldset">
          <div class="form-grid">
            <div class="field"><label for="f-room" class="req">Phòng</label><select id="f-room" name="room_id" class="input" ${editing ? 'disabled' : ''}>${roomOptions}</select></div>
            <div class="field"><label for="f-tenant">Người thuê</label><select id="f-tenant" name="tenant_id" class="input">${tenantOptions(v.room_id, v.tenant_id)}</select></div>
            <div class="field"><span class="label req">Hoá đơn tháng</span>
              <div style="display:flex;gap:8px">
                <select name="p_month" class="input" aria-label="Tháng">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === pm ? 'selected' : ''}>Tháng ${String(i + 1).padStart(2, '0')}</option>`).join('')}</select>
                <select name="p_year" class="input" aria-label="Năm">${years.map((y) => `<option ${y === py ? 'selected' : ''}>${y}</option>`).join('')}</select>
              </div></div>
            <div class="field"><label for="f-date" class="req">Ngày lập</label><input id="f-date" type="date" name="issue_date" class="input" value="${esc(v.issue_date)}"></div>
          </div>
        </fieldset>

        <fieldset class="fieldset">
          <div class="fieldset-title">${icon('bolt')}Điện</div>
          <div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
            <div class="field"><label for="f-eo">Chỉ số cũ</label><input id="f-eo" name="elec_old" class="input num" data-reading inputmode="decimal" value="${esc(num(v.elec_old))}"></div>
            <div class="field"><label for="f-en">Chỉ số mới</label><input id="f-en" name="elec_new" class="input num" data-reading inputmode="decimal" value="${esc(num(v.elec_new))}"></div>
            <div class="field"><label for="f-ep">Đơn giá (đ/kWh)</label><input id="f-ep" name="elec_price" class="input num" data-money value="${money(v.elec_price)}"></div>
          </div>
          <p class="hint muted" data-out="elec" style="margin-top:6px"></p>
        </fieldset>

        <fieldset class="fieldset">
          <div class="fieldset-title">${icon('drop')}Nước</div>
          <div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
            <div class="field"><label for="f-wo">Chỉ số cũ</label><input id="f-wo" name="water_old" class="input num" data-reading inputmode="decimal" value="${esc(num(v.water_old))}"></div>
            <div class="field"><label for="f-wn">Chỉ số mới</label><input id="f-wn" name="water_new" class="input num" data-reading inputmode="decimal" value="${esc(num(v.water_new))}"></div>
            <div class="field"><label for="f-wp">Đơn giá (đ/m³)</label><input id="f-wp" name="water_price" class="input num" data-money value="${money(v.water_price)}"></div>
          </div>
          <p class="hint muted" data-out="water" style="margin-top:6px"></p>
        </fieldset>

        <fieldset class="fieldset">
          <div class="fieldset-title">${icon('door')}Tiền phòng</div>
          <div class="form-grid">
            <div class="field"><label for="f-rent">Số tiền</label><div class="input-wrap"><input id="f-rent" name="rent" class="input num" data-money value="${money(v.rent)}"><span class="suffix">đ</span></div></div>
            <div class="field"><label for="f-rent-note">Diễn giải (in trên hoá đơn)</label><input id="f-rent-note" name="rent_note" class="input" value="${esc(v.rent_note)}" placeholder="VD: Thuê từ 19/7 đến 10/8"></div>
          </div>
          <details style="margin-top:10px">
            <summary class="muted" style="cursor:pointer;font-size:14px">Tính tiền phòng theo số ngày ở</summary>
            <div class="form-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));margin-top:10px;align-items:end">
              <div class="field"><label for="f-from">Từ ngày</label><input id="f-from" type="date" class="input" data-pro="from"></div>
              <div class="field"><label for="f-to">Đến ngày</label><input id="f-to" type="date" class="input" data-pro="to"></div>
              <button type="button" class="btn" data-pro-apply>Áp dụng</button>
            </div>
            <p class="hint muted" data-out="pro" style="margin-top:6px">Giá theo ngày = giá thuê tháng ÷ 30, làm tròn đến nghìn đồng.</p>
          </details>
        </fieldset>

        <fieldset class="fieldset">
          <div class="fieldset-title">${icon('receipt')}Phí dịch vụ & khoản khác</div>
          <div data-fees>${v.fees.map(feeRow).join('')}</div>
          <button type="button" class="btn sm" data-add-fee>${icon('plus')}Thêm khoản</button>
          <div class="form-grid" style="margin-top:14px">
            <div class="field"><label for="f-adj">Giảm trừ (−) / phụ thu (+)</label><div class="input-wrap"><input id="f-adj" name="adjust" class="input num" data-money data-negative value="${v.adjust ? money(v.adjust) : ''}" placeholder="0"><span class="suffix">đ</span></div></div>
            <div class="field"><label for="f-adj-note">Lý do</label><input id="f-adj-note" name="adjust_note" class="input" value="${esc(v.adjust_note)}" placeholder="VD: Không dùng wifi"></div>
            <div class="field full"><label for="f-note">Ghi chú hoá đơn</label><textarea id="f-note" name="note" class="input" rows="2">${esc(v.note)}</textarea></div>
          </div>
        </fieldset>
        <p class="form-error"></p>
      </form>`,
    foot: `
      <div class="left"><span class="muted">Tổng cộng</span> <b style="font-size:20px" data-out="total"></b> <span class="faint" data-out="round"></span></div>
      <button type="button" class="btn" data-close>Huỷ</button>
      <button type="submit" form="inv-form" class="btn primary">${icon('check')}${editing ? 'Lưu thay đổi' : 'Lập hoá đơn'}</button>`,
  });
  const form = m.el.querySelector('#inv-form');
  bindMoneyInputs(form);
  const feesBox = form.querySelector('[data-fees]');

  const collect = () => {
    const fees = [...feesBox.querySelectorAll('[data-fee]')].map((row) => ({
      name: row.querySelector('[name=fee_name]').value.trim(),
      amount: parseMoney(row.querySelector('[name=fee_amount]').value) || 0,
      detail: row.querySelector('[name=fee_detail]').value.trim(),
    })).filter((f) => f.name || f.amount);
    const tVal = form.tenant_id.value;
    return {
      room_id: Number(form.room_id.value),
      tenant_id: tVal ? Number(tVal) : null,
      period: `${form.p_year.value}-${String(form.p_month.value).padStart(2, '0')}`,
      issue_date: form.issue_date.value,
      elec_old: parseReading(form.elec_old.value), elec_new: parseReading(form.elec_new.value), elec_price: parseMoney(form.elec_price.value) || 0,
      water_old: parseReading(form.water_old.value), water_new: parseReading(form.water_new.value), water_price: parseMoney(form.water_price.value) || 0,
      rent: parseMoney(form.rent.value) || 0, rent_note: form.rent_note.value.trim(),
      fees, adjust: parseMoney(form.adjust.value) || 0, adjust_note: form.adjust_note.value.trim(), note: form.note.value.trim(),
    };
  };
  const update = () => {
    const val = collect();
    const c = computeTotal(val);
    const out = (k) => m.el.querySelector(`[data-out=${k}]`);
    const describe = (u, unit, amount, oldV, newV, input) => {
      input.classList.toggle('invalid', u !== null && u < 0);
      if (Number.isNaN(oldV) || Number.isNaN(newV)) return 'Chỉ số không hợp lệ.';
      if (u === null) return 'Nhập chỉ số cũ và mới để tính tiền.';
      if (u < 0) return 'Chỉ số mới đang nhỏ hơn chỉ số cũ.';
      return `Tiêu thụ ${num(u)} ${unit} → ${vnd(amount)}`;
    };
    out('elec').textContent = describe(c.eu, 'kWh', c.elec, val.elec_old, val.elec_new, form.elec_new);
    out('water').textContent = describe(c.wu, 'm³', c.water, val.water_old, val.water_new, form.water_new);
    out('total').textContent = vnd(c.total);
    const r = out('round');
    if (r) r.textContent = c.rounding ? `(đã làm tròn ${c.rounding > 0 ? '+' : ''}${money(c.rounding)} đ)` : '';
  };
  form.addEventListener('input', update);
  form.addEventListener('change', update);

  if (!editing) {
    form.room_id.addEventListener('change', () => {
      const newRid = Number(form.room_id.value);
      const t = mainTenant(newRid);
      form.tenant_id.innerHTML = tenantOptions(newRid, t?.id ?? null);
      const p = previousReadings(newRid, collect().period);
      form.elec_old.value = num(p.elec);
      form.water_old.value = num(p.water);
      form.rent.value = money(room(newRid)?.rent || 0);
      // Mỗi nhà có đơn giá điện nước riêng.
      const pr = roomSettings(newRid).prices || {};
      form.elec_price.value = money(pr.electricity ?? 0);
      form.water_price.value = money(pr.water ?? 0);
      feesBox.innerHTML = defaultFees(newRid, invoiceOccupants(newRid, t?.id, collect().period)).map(feeRow).join('');
      bindMoneyInputs(feesBox);
      update();
    });
  }
  form.addEventListener('click', (e) => {
    if (e.target.closest('[data-add-fee]')) {
      feesBox.insertAdjacentHTML('beforeend', feeRow());
      bindMoneyInputs(feesBox);
      feesBox.lastElementChild.querySelector('input').focus();
    }
    const rm = e.target.closest('[data-remove-fee]');
    if (rm) { rm.closest('[data-fee]').remove(); update(); }
    if (e.target.closest('[data-pro-apply]')) {
      const from = form.querySelector('[data-pro=from]').value;
      const to = form.querySelector('[data-pro=to]').value;
      const outP = form.querySelector('[data-out=pro]');
      if (!from || !to || to <= from) { outP.textContent = 'Chọn ngày bắt đầu và ngày kết thúc (sau ngày bắt đầu).'; return; }
      const days = daysBetween(from, to);
      const base = room(Number(form.room_id.value))?.rent || 0;
      const amount = Math.round((base * days) / 30 / 1000) * 1000;
      form.rent.value = money(amount);
      form.rent_note.value = `Thuê từ ${fmtDate(from).slice(0, 5)} đến ${fmtDate(to).slice(0, 5)} (${days} ngày)`;
      outP.textContent = `${days} ngày × ${money(base)} ÷ 30 = ${vnd(amount)}`;
      update();
    }
  });
  update();

  handleSubmit(form, m.el.querySelector('button[type=submit]'), async () => {
    const val = collect();
    for (const [k, label] of [['elec_old', 'điện cũ'], ['elec_new', 'điện mới'], ['water_old', 'nước cũ'], ['water_new', 'nước mới']]) {
      if (Number.isNaN(val[k])) throw new Error(`Chỉ số ${label} không hợp lệ.`);
    }
    if (!val.issue_date) throw new Error('Vui lòng chọn ngày lập hoá đơn.');
    let savedId = inv?.id;
    if (editing) {
      await api.put(`/api/invoices/${inv.id}`, val);
    } else {
      try {
        savedId = (await api.post('/api/invoices', val)).ids[0];
      } catch (err) {
        if (err.data?.code !== 'duplicate') throw err;
        const ok = await confirmBox({ title: 'Đã có hoá đơn tháng này', message: `${esc(err.message)} Vẫn lập thêm một hoá đơn nữa?`, ok: 'Lập thêm' });
        if (!ok) return;
        savedId = (await api.post('/api/invoices', { ...val, allow_duplicate: true })).ids[0];
      }
    }
    m.close();
    await refresh();
    toast(editing ? 'Đã lưu hoá đơn.' : 'Đã lập hoá đơn.');
    openInvoice(savedId);
  });
}

export { roomTenants };
