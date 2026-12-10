// Phiên bản của giao diện. Phải trùng APP_VERSION trong app/server.py.
// Khác nhau nghĩa là trình duyệt đang dùng giao diện của một bản app khác với bản đang chạy.
export const APP_VERSION = '2.1.0';

/** So sánh hai phiên bản dạng "2.0.1": số âm nếu a cũ hơn b, 0 nếu bằng nhau. */
export function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '0').split('.').map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}
