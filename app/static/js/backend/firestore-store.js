// Kho dữ liệu trên Firestore cho backend/api.js.
//
// - Giữ một bản sao các tài liệu người dùng được xem trong bộ nhớ (cache); các chức năng đọc từ đây.
// - sync(): chỉ tải phần thay đổi (updated_at mới hơn lần trước), để ít lượt đọc nhất.
// - commit(ops): ghi một lượt (writeBatch), cập nhật bản sao ngay; xoá = đánh dấu deleted.
// - Người quản lý chỉ tải dữ liệu các nhà được giao, đúng như luật bảo mật (firestore.rules).
//
// fs: các hàm của Firebase Firestore (gói 'firebase/firestore' hoặc file firebase-firestore.js),
// truyền vào để chạy được cả trong trình duyệt lẫn khi kiểm thử bằng Node.

import { ApiError } from './logic.js';

// Bảng có property_id: người quản lý lọc theo nhà.
const BY_PROPERTY = ['rooms', 'tenants', 'invoices', 'payments', 'transactions', 'readings'];
export const SYNCED = ['properties', ...BY_PROPERTY, 'handovers', 'members', 'config'];
// Lùi mốc đồng bộ một chút để không sót thay đổi ghi cùng lúc trên máy khác.
const SKEW_MS = 60_000;

const pad = (n) => String(n).padStart(2, '0');

// Giờ máy chủ -> 'YYYY-MM-DD HH:MM:SS' theo giờ máy (như app cũ).
export function localStamp(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

const isTimestamp = (v) => v !== null && typeof v === 'object' && typeof v.toDate === 'function'
  && typeof v.toMillis === 'function';

export function createFirestoreStore({ db, fs, ident, onError = () => {}, commitWaitMs = 10_000 }) {
  const cache = new Map(SYNCED.map((c) => [c, new Map()]));
  const lastSeen = new Map(); // col -> mili giây của updated_at mới nhất đã tải
  const isOwner = Boolean(ident.owner);
  const pids = isOwner ? null : (ident.user.property_ids || []).slice(0, 30);
  const myEmail = ident.email;

  function toRow(snap) {
    const data = snap.data({ serverTimestamps: 'estimate' });
    let stampMs = 0;
    for (const [k, v] of Object.entries(data)) {
      if (isTimestamp(v)) {
        if (k === 'updated_at') stampMs = v.toMillis();
        data[k] = localStamp(v.toDate());
      }
    }
    return { row: data, stampMs };
  }

  function absorb(col, snaps) {
    const map = cache.get(col);
    let max = lastSeen.get(col) || 0;
    for (const snap of snaps) {
      if (!snap.exists()) {
        map.delete(snap.id);
        continue;
      }
      const { row, stampMs } = toRow(snap);
      map.set(snap.id, row);
      if (stampMs > max) max = stampMs;
    }
    lastSeen.set(col, max);
  }

  // Các truy vấn cho một bảng, đúng phạm vi người dùng được đọc.
  function queriesFor(col, since) {
    const ref = fs.collection(db, col);
    const after = since ? [fs.where('updated_at', '>', fs.Timestamp.fromMillis(since))] : [];
    if (isOwner) return [fs.query(ref, ...after)];
    if (!pids.length) return [];
    if (BY_PROPERTY.includes(col)) return [fs.query(ref, fs.where('property_id', 'in', pids), ...after)];
    if (col === 'properties') return [fs.query(ref, fs.where('id', 'in', pids), ...after)];
    if (col === 'handovers') return [fs.query(ref, fs.where('user_id', '==', ident.user.id), ...after)];
    return [];
  }

  async function syncCol(col) {
    if (col === 'config' || (col === 'members' && !isOwner)) {
      // Vài tài liệu lẻ: đọc thẳng.
      const paths = col === 'config' ? ['config/settings', 'config/people', 'config/summary'] : [`members/${myEmail}`];
      const snaps = await Promise.all(paths.map((p) => fs.getDoc(fs.doc(db, p))));
      absorb(col, snaps);
      return;
    }
    const seen = lastSeen.get(col);
    const since = seen ? seen - SKEW_MS : 0;
    for (const q of queriesFor(col, since)) {
      const res = await fs.getDocs(q);
      absorb(col, res.docs);
    }
  }

  async function sync() {
    await Promise.all(SYNCED.map(syncCol));
  }

  const ref = (col, key) => fs.doc(db, col, String(key));

  function all(col) {
    return [...(cache.get(col)?.values() || [])].filter((r) => !r.deleted);
  }

  function get(col, key) {
    const r = cache.get(col)?.get(String(key));
    return r && !r.deleted ? r : null;
  }

  // Ghi một lượt. Bản sao trong máy đổi ngay; nếu máy chủ từ chối thì trả lại như cũ và báo lỗi.
  // Mất mạng: Firestore giữ lại để gửi sau, không bắt người dùng chờ quá commitWaitMs.
  async function commit(ops) {
    const batch = fs.writeBatch(db);
    const now = localStamp(new Date());
    const undo = [];
    for (const op of ops) {
      const r = ref(op.col, op.key);
      const map = cache.get(op.col) || new Map();
      if (!cache.has(op.col)) cache.set(op.col, map);
      const old = map.get(String(op.key));
      undo.push([map, String(op.key), old]);
      const stamp = fs.serverTimestamp();
      if (op.type === 'set') {
        const data = op.col === 'activity' ? { ...op.data, at: stamp } : { ...op.data, updated_at: stamp };
        batch.set(r, data);
        map.set(String(op.key), op.col === 'activity' ? { ...op.data, at: now } : { ...op.data, updated_at: now });
      } else if (op.type === 'update') {
        batch.update(r, { ...op.data, updated_at: stamp });
        map.set(String(op.key), { ...old, ...op.data, updated_at: now });
      } else if (op.type === 'delete') {
        batch.update(r, { ...(op.data || {}), deleted: true, updated_at: stamp });
        map.set(String(op.key), { ...old, ...(op.data || {}), deleted: true, updated_at: now });
      } else if (op.type === 'remove') {
        batch.delete(r);
        map.delete(String(op.key));
      } else {
        throw new Error(`thao tác lạ: ${op.type}`);
      }
    }
    const rollback = () => {
      for (const [map, key, old] of undo.reverse()) {
        if (old === undefined) map.delete(key);
        else map.set(key, old);
      }
    };
    const sent = batch.commit();
    let waited = false;
    const timer = new Promise((resolve) => {
      setTimeout(() => {
        waited = true;
        resolve();
      }, commitWaitMs);
    });
    try {
      await Promise.race([sent, timer]);
    } catch (e) {
      rollback();
      throw writeError(e);
    }
    if (waited) {
      // Chưa gửi được (mất mạng): vẫn coi là đã lưu trên máy; nếu sau đó bị từ chối thì báo.
      sent.catch((e) => {
        rollback();
        onError(writeError(e));
      });
    }
  }

  async function activity({ before = null, user = null, propertyId = null, limit = 200 } = {}) {
    const conds = [];
    if (before) conds.push(fs.where('id', '<', before));
    if (user === 'owner') conds.push(fs.where('user_id', '==', null));
    else if (user !== null) conds.push(fs.where('user_id', '==', user));
    if (propertyId) conds.push(fs.where('property_id', '==', propertyId));
    const q = fs.query(fs.collection(db, 'activity'), ...conds, fs.orderBy('id', 'desc'), fs.limit(limit));
    const res = await fs.getDocs(q);
    return res.docs.map((s) => toRow(s).row);
  }

  return {
    sync, all, get, commit, activity,
    config: (name) => get('config', name),
    cache,
  };
}

function writeError(e) {
  if (e instanceof ApiError) return e;
  if (e?.code === 'permission-denied') return new ApiError(403, 'Bạn không có quyền ghi dữ liệu này.');
  return new ApiError(503, `Không lưu được lên máy chủ: ${e?.message || e}`);
}

// Mã số mới cho bản ghi: mili giây hiện tại × 1000 + số ngẫu nhiên, đủ nhỏ để là số nguyên chính xác.
export const timeIds = {
  last: 0,
  next() {
    let id = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    if (id <= this.last) id = this.last + 1;
    this.last = id;
    return id;
  },
};
