// Phiên bản của app. Phải trùng với app/static/version.json (file này luôn tải mới từ máy chủ):
// khác nhau nghĩa là đã có bản mới, cần tải lại trang.
export const APP_VERSION = '3.0.0';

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

/** Hỏi máy chủ phiên bản mới nhất; mất mạng thì trả về null. */
export async function latestVersion() {
  try {
    const res = await fetch('version.json', { cache: 'no-store' });
    if (!res.ok) return null;
    return String((await res.json()).version || '');
  } catch {
    return null;
  }
}
