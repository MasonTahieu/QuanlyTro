// Biểu đồ cột nhóm (thu / chi theo tháng): SVG tự vẽ, có chú giải và chú thích khi rê chuột / chạm.
import { compact, debounce, esc, vnd } from './util.js';

function niceStep(max, count) {
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return nice * mag;
}

/** Cột bo tròn 4px ở đầu, đáy vuông trên trục. */
function barPath(x, y, w, h, radius) {
  const r = Math.min(radius, w / 2, h);
  const f = (n) => Math.round(n * 100) / 100;
  return `M${f(x)},${f(y + h)}V${f(y + r)}A${f(r)},${f(r)} 0 0 1 ${f(x + r)},${f(y)}H${f(x + w - r)}A${f(r)},${f(r)} 0 0 1 ${f(x + w)},${f(y + r)}V${f(y + h)}Z`;
}

/**
 * @param {HTMLElement} container
 * @param {{categories: string[], titles?: string[], series: {name: string, cls: string, color: string, values: number[]}[],
 *          extra?: (i: number) => string, height?: number, label?: string,
 *          onSelect?: (i: number) => void, selectHint?: string, short?: string[]}} opts
 *   onSelect: bấm (hoặc Enter) vào một cột thì gọi hàm này, ví dụ để mở chi tiết tháng đó.
 *   short: nhãn ngắn dưới trục, dùng khi biểu đồ hẹp (điện thoại) để các nhãn không đè lên nhau.
 */
export function barChart(container, {
  categories, titles = categories, series, extra = null, height = 250, label = 'Biểu đồ', onSelect = null, selectHint = '',
  short = null,
}) {
  let lastWidth = 0;

  const draw = () => {
    const W = Math.max(300, Math.floor(container.clientWidth || 640));
    lastWidth = W;
    const H = height;
    const m = { top: 12, right: 4, bottom: 28, left: 50 };
    const pw = W - m.left - m.right;
    const ph = H - m.top - m.bottom;
    const max = Math.max(0, ...series.flatMap((s) => s.values));
    const step = niceStep(max || 1, 4);
    const top = Math.max(step, Math.ceil(max / step) * step);
    const yOf = (v) => m.top + ph - (v / top) * ph;
    const n = categories.length;
    const band = pw / n;
    // Nhãn dài hơn bề rộng mỗi cột thì dùng nhãn ngắn (ước lượng 7px mỗi ký tự cỡ chữ 12px).
    const labels = short && categories.some((c) => c.length * 7 + 4 > band) ? short : categories;
    const k = series.length;
    const gap = 2;
    const barW = Math.max(3, Math.min(24, (band * 0.7 - gap * (k - 1)) / k));
    const groupW = barW * k + gap * (k - 1);

    let grid = '';
    let yLabels = '';
    for (let v = 0; v <= top + step / 1000; v += step) {
      const y = Math.round(yOf(v)) + 0.5;
      if (v > 0) grid += `<line x1="${m.left}" x2="${W - m.right}" y1="${y}" y2="${y}"/>`;
      yLabels += `<text x="${m.left - 8}" y="${y + 4}" text-anchor="end">${v === 0 ? '0' : esc(compact(v))}</text>`;
    }
    const baseY = Math.round(yOf(0)) + 0.5;

    let bands = '';
    categories.forEach((c, i) => {
      const x0 = m.left + i * band;
      const gx = x0 + (band - groupW) / 2;
      let bars = '';
      series.forEach((s, j) => {
        const v = s.values[i] || 0;
        if (v <= 0) return;
        const h = Math.max(1.5, (v / top) * ph);
        bars += `<path class="${s.cls}" d="${barPath(gx + j * (barW + gap), m.top + ph - h, barW, h, 4)}"/>`;
      });
      const aria = `${titles[i]}: ${series.map((s) => `${s.name} ${vnd(s.values[i] || 0)}`).join(', ')}${onSelect && selectHint ? `. ${selectHint}` : ''}`;
      bands += `
        <g class="band" tabindex="0" data-i="${i}" role="${onSelect ? 'link' : 'img'}" aria-label="${esc(aria)}">
          <rect class="hit" x="${x0}" y="${m.top}" width="${band}" height="${ph}" fill="transparent"/>
          ${bars}
          <text x="${x0 + band / 2}" y="${H - 8}" text-anchor="middle">${esc(labels[i])}</text>
        </g>`;
    });

    container.innerHTML = `
      <div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>
      <div class="chart-box">
        <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${esc(label)}">
          <g class="grid">${grid}</g>
          <g>${yLabels}</g>
          <g class="axis"><line x1="${m.left}" x2="${W - m.right}" y1="${baseY}" y2="${baseY}"/></g>
          ${bands}
        </svg>
        <div class="tooltip" hidden></div>
      </div>`;

    const box = container.querySelector('.chart-box');
    const tip = container.querySelector('.tooltip');
    const show = (g) => {
      const i = Number(g.dataset.i);
      tip.innerHTML = `
        <div class="t-head">${esc(titles[i])}</div>
        ${series.map((s) => `<div class="t-row"><span class="key" style="background:${s.color}"></span><b>${vnd(s.values[i] || 0)}</b><span class="lbl">${esc(s.name)}</span></div>`).join('')}
        ${extra ? extra(i) : ''}
        ${onSelect && selectHint ? `<div class="t-hint">${esc(selectHint)}</div>` : ''}`;
      tip.hidden = false;
      const br = g.querySelector('rect.hit').getBoundingClientRect();
      const cr = box.getBoundingClientRect();
      const tw = tip.offsetWidth;
      let left = br.right - cr.left + 8;
      if (left + tw > cr.width) left = br.left - cr.left - tw - 8;
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = '6px';
    };
    const hide = () => { tip.hidden = true; };
    container.querySelectorAll('.band').forEach((g) => {
      g.addEventListener('mouseenter', () => show(g));
      g.addEventListener('focus', () => show(g));
      g.addEventListener('click', () => (onSelect ? onSelect(Number(g.dataset.i)) : show(g)));
      if (onSelect) {
        g.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onSelect(Number(g.dataset.i));
        });
      }
      g.addEventListener('mouseleave', hide);
      g.addEventListener('blur', hide);
    });
  };

  draw();
  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(debounce(() => {
      if (!container.isConnected) { ro.disconnect(); return; }
      if (Math.abs(container.clientWidth - lastWidth) > 4) draw();
    }, 120));
    ro.observe(container);
  }
}
