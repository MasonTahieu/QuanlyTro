// Gọi API máy chủ.

async function request(method, url, body, { keepalive = false } = {}) {
  const headers = {};
  let payload;
  if (method !== 'GET') headers['X-App'] = 'nhatro';
  if (body instanceof Blob || body instanceof ArrayBuffer) {
    payload = body;
    headers['Content-Type'] = 'application/octet-stream';
  } else if (body !== undefined) {
    payload = JSON.stringify(body);
    headers['Content-Type'] = 'application/json';
  }
  let res;
  try {
    // keepalive: vẫn gửi xong khi trang vừa bị đóng hay chuyển sang ứng dụng khác (lưu số điện nước).
    res = await fetch(url, { method, headers, body: payload, credentials: 'same-origin', cache: 'no-store', keepalive });
  } catch {
    const err = new Error('Không kết nối được với app. Hãy kiểm tra cửa sổ chạy app trên máy tính còn mở không.');
    err.status = 0;
    throw err;
  }
  const type = res.headers.get('Content-Type') || '';
  const data = type.includes('json') ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const err = new Error(data?.error || `Có lỗi xảy ra (mã ${res.status}).`);
    err.status = res.status;
    err.data = data || {};
    if (res.status === 401) window.dispatchEvent(new CustomEvent('auth-required'));
    throw err;
  }
  return data;
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}, opts = {}) => request('PUT', url, body, opts),
  del: (url) => request('DELETE', url),
  upload: (url, file) => request('POST', url, file),
};
