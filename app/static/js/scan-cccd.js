// Quét mã QR trên CCCD bằng camera hoặc ảnh có sẵn. Ảnh chỉ xử lý ngay trong máy: không tải lên, không lưu.
// Có BarcodeDetector (Chrome, Android) thì dùng nó; không có (Safari) thì dùng jsQR, chỉ tải khi cần.
import { parseCccdQr, qrBytesToText } from './cccd.js';
import { icon, modal } from './ui.js';

let jsQRPromise = null;
const loadJsQR = () => {
  if (!jsQRPromise) jsQRPromise = import('../vendor/jsqr/jsQR.js').then((m) => m.default).catch((e) => { jsQRPromise = null; throw e; });
  return jsQRPromise;
};

let detectorPromise = null;
function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      if (!('BarcodeDetector' in window)) return null;
      try {
        const formats = await window.BarcodeDetector.getSupportedFormats();
        return formats.includes('qr_code') ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null;
      } catch { return null; }
    })();
  }
  return detectorPromise;
}

/** Tìm mã QR trong canvas: trả về các chuỗi đọc được (có thể rỗng). */
async function readCanvas(canvas, { thorough = false } = {}) {
  const out = [];
  const detector = await getDetector();
  if (detector) {
    try {
      for (const c of await detector.detect(canvas)) if (c.rawValue) out.push(c.rawValue);
    } catch { /* thử tiếp bằng jsQR */ }
    if (out.length) return out;
  }
  const jsQR = await loadJsQR();
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(img.data, img.width, img.height, { inversionAttempts: thorough ? 'attemptBoth' : 'dontInvert' });
  if (code) out.push(qrBytesToText(code.binaryData));
  return out;
}

/** Vẽ ảnh (hoặc một vùng của nó) vào canvas, cạnh dài nhất không quá `max`. */
function toCanvas(source, sw, sh, max, crop = null) {
  const [sx, sy, cw, ch] = crop || [0, 0, sw, sh];
  const k = Math.min(1, max / Math.max(cw, ch));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cw * k));
  canvas.height = Math.max(1, Math.round(ch * k));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, cw, ch, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Ảnh chụp thẻ: thử vài cỡ và vài vùng (cả ảnh, giữa ảnh, nửa trên/dưới, trái/phải). */
async function readImageFile(file) {
  const bmp = await createImageBitmap(file);
  try {
    const { width: w, height: h } = bmp;
    const crops = [null, [w * 0.15, h * 0.15, w * 0.7, h * 0.7],
      [0, 0, w, h / 2], [0, h / 2, w, h / 2], [0, 0, w / 2, h], [w / 2, 0, w / 2, h]];
    let seen = null;
    for (const max of [1600, 1000, 2400]) {
      for (const crop of crops) {
        for (const text of await readCanvas(toCanvas(bmp, w, h, max, crop), { thorough: true })) {
          const r = parseCccdQr(text);
          if (r) return { result: r };
          seen = text;
        }
      }
    }
    return { result: null, other: seen };
  } finally { bmp.close?.(); }
}

const canUseCamera = () => window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);

/**
 * Mở màn quét. Trả về thông tin đọc được từ CCCD ({ id_number, name, birth_date, gender, hometown, ... })
 * hoặc null nếu người dùng đóng.
 */
export function scanCccd() {
  return new Promise((resolve) => {
    let stream = null;
    let done = false;
    let timer = 0;
    const camera = canUseCamera();
    const m = modal({
      title: 'Quét mã QR trên CCCD',
      body: `
        <div class="scan">
          ${camera ? `
            <div class="scan-view" data-out="view">
              <video playsinline muted autoplay></video>
              <div class="scan-frame" aria-hidden="true"></div>
            </div>` : ''}
          <p class="scan-status" data-out="status" role="status">${camera
    ? 'Đang mở camera…'
    : 'Máy này không mở được camera trong trình duyệt. Chọn ảnh chụp mặt trước của thẻ.'}</p>
          <p class="hint">Mã QR in ở mặt trước thẻ. Chụp rõ nét, đủ sáng, không bị loá. Ảnh chỉ đọc ngay trên máy, không gửi đi, không lưu lại.</p>
          <input type="file" accept="image/*" data-file hidden>
        </div>`,
      foot: `<button type="button" class="btn" data-close>Huỷ</button>
             <button type="button" class="btn ${camera ? '' : 'primary'}" data-act="file">${icon('image')}Chọn ảnh có sẵn</button>`,
      onClose: () => finish(null),
    });
    const status = (text, kind = '') => {
      const el = m.el.querySelector('[data-out=status]');
      el.textContent = text;
      el.dataset.kind = kind;
    };

    function stopCamera() {
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    function finish(result) {
      if (done) return;
      done = true;
      stopCamera();
      resolve(result);
      m.close();
    }
    const notCccd = () => status('Đã đọc được một mã QR nhưng không phải mã của CCCD. Hãy quét mã QR ở mặt trước thẻ.', 'warn');

    async function startCamera() {
      const video = m.el.querySelector('video');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
      } catch (e) {
        m.el.querySelector('[data-out=view]').hidden = true;
        status(e?.name === 'NotAllowedError'
          ? 'Chưa được phép dùng camera. Cho phép trong cài đặt trình duyệt, hoặc chọn ảnh chụp thẻ.'
          : 'Không mở được camera. Chọn ảnh chụp mặt trước của thẻ.', 'warn');
        return;
      }
      if (done) { stopCamera(); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      status('Đưa mã QR vào khung, giữ yên máy một chút.');
      const tick = async () => {
        if (done || !stream) return;
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w && h) {
          // Chỉ đọc vùng giữa (khung ngắm) cho nhanh.
          const side = Math.min(w, h) * 0.8;
          const canvas = toCanvas(video, w, h, 900, [(w - side) / 2, (h - side) / 2, side, side]);
          try {
            for (const text of await readCanvas(canvas)) {
              const r = parseCccdQr(text);
              if (r) { finish(r); return; }
              notCccd();
            }
          } catch { /* khung hình lỗi: bỏ qua */ }
        }
        timer = setTimeout(tick, 150);
      };
      tick();
    }

    const fileInput = m.el.querySelector('[data-file]');
    m.el.querySelector('[data-act=file]').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      status('Đang đọc ảnh…');
      try {
        const { result, other } = await readImageFile(file);
        if (result) { finish(result); return; }
        if (other) notCccd();
        else status('Không tìm thấy mã QR trong ảnh. Chụp gần hơn, rõ nét, để mã QR chiếm phần lớn ảnh.', 'warn');
      } catch {
        status('Không mở được ảnh này. Thử ảnh khác (JPG, PNG).', 'warn');
      }
    });

    if (camera) startCamera();
    loadJsQR().catch(() => {});
  });
}
