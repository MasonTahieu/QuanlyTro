// Gọi các chức năng /api/...: chạy ngay trong trình duyệt (backend/api.js), dữ liệu trên Firebase.
import { handle } from './cloud.js';

async function request(method, url, body) {
  let res;
  try {
    res = await handle(method, url, body === undefined ? null : structuredClone(body));
  } catch (e) {
    console.error(e);
    const err = new Error(`Có lỗi xảy ra: ${e?.message || e}`);
    err.status = 500;
    throw err;
  }
  if (res.status >= 400) {
    const err = new Error(res.body?.error || `Có lỗi xảy ra (mã ${res.status}).`);
    err.status = res.status;
    err.data = res.body || {};
    if (res.status === 401) window.dispatchEvent(new CustomEvent('auth-required'));
    throw err;
  }
  // Trả bản sao để giao diện sửa thoải mái mà không đụng vào dữ liệu đang giữ.
  return structuredClone(res.body);
}

export const api = {
  get: (url) => request('GET', url),
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body = {}) => request('PUT', url, body),
  del: (url) => request('DELETE', url),
};
