// Kết nối Firebase: đăng nhập Google, kho dữ liệu Firestore, backend chạy trong trình duyệt.
//
// Mở app trên máy (localhost, 127.0.0.1) thì dùng trình giả lập Firebase để thử, không đụng dữ liệu thật.
import { initializeApp } from '../vendor/firebase/firebase-app.js';
import {
  GoogleAuthProvider, browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator,
  getRedirectResult, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, signInWithPopup,
  signInWithRedirect, signOut,
} from '../vendor/firebase/firebase-auth.js';
import * as fs from '../vendor/firebase/firebase-firestore.js';
import { createBackend } from './backend/api.js';
import { createFirestoreStore, timeIds } from './backend/firestore-store.js';
import { FIREBASE_CONFIG } from './firebase-config.js';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const EMULATOR_HOST = location.hostname;

function config() {
  if (LOCAL) return { apiKey: 'demo-key', projectId: 'demo-nhatro', authDomain: location.host, appId: 'demo' };
  // Mở bằng tên miền khác của chính dự án (web.app / firebaseapp.com): đăng nhập ngay trên tên miền đó,
  // tránh lỗi chặn cookie bên thứ ba trên Safari.
  const host = location.hostname;
  if (host.endsWith('.web.app') || host.endsWith('.firebaseapp.com')) return { ...FIREBASE_CONFIG, authDomain: host };
  return FIREBASE_CONFIG;
}

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = {
  today: () => localDate(),
  minute: () => {
    const d = new Date();
    return `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  },
};

const app = initializeApp(config());
const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
let db;
try {
  db = fs.initializeFirestore(app, {
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  });
} catch {
  // Trình duyệt không cho lưu dữ liệu (VD chế độ riêng tư cũ): vẫn chạy, chỉ không dùng được khi mất mạng.
  db = fs.getFirestore(app);
}
if (LOCAL) {
  connectAuthEmulator(auth, `http://${EMULATOR_HOST}:9099`, { disableWarnings: true });
  fs.connectFirestoreEmulator(db, EMULATOR_HOST, 8080);
}
auth.languageCode = 'vi';

const errorListeners = new Set();
const session = { status: 'loading', email: null, name: null, ident: null, store: null, backend: null };

function emitError(err) {
  for (const fn of errorListeners) fn(err);
}

async function readMember(email) {
  const ref = fs.doc(db, 'members', email);
  try {
    return await fs.getDoc(ref);
  } catch (e) {
    // Mất mạng: dùng bản đã lưu trong máy.
    try { return await fs.getDocFromCache(ref); } catch { throw e; }
  }
}

function identFrom(email, member) {
  if (member.role === 'owner') return { owner: true, email, user: null };
  return {
    owner: false,
    email,
    user: { ...member, email, property_ids: (member.property_ids || []).map(Number) },
  };
}

async function openSession(user) {
  const email = (user.email || '').toLowerCase();
  session.email = email;
  session.name = user.displayName || email;
  if (!email || !user.emailVerified) return { status: 'not-member', email };
  let snap;
  try {
    snap = await readMember(email);
  } catch (e) {
    if (e?.code === 'permission-denied') return { status: 'not-member', email };
    throw e;
  }
  const member = snap.exists() ? snap.data() : null;
  if (!member || member.active !== true) return { status: member ? 'locked' : 'not-member', email };
  session.ident = identFrom(email, member);
  session.store = createFirestoreStore({ db, fs, ident: session.ident, onError: emitError });
  session.backend = createBackend({ store: session.store, ids: timeIds, clock });
  await session.store.load();
  // Lần đăng nhập cuối (để chủ nhà xem); lỗi thì bỏ qua.
  fs.updateDoc(fs.doc(db, 'members', email), { last_login: fs.serverTimestamp() }).catch(() => {});
  return { status: 'ready', email };
}

/** Chờ Firebase biết ai đang đăng nhập rồi mở dữ liệu: {status: 'signed-out'|'not-member'|'locked'|'ready', email}. */
export function init() {
  return new Promise((resolve, reject) => {
    getRedirectResult(auth).catch((e) => emitError(e));
    const stop = onAuthStateChanged(auth, async (user) => {
      stop();
      if (!user) {
        session.status = 'signed-out';
        resolve({ status: 'signed-out' });
        return;
      }
      try {
        const res = await openSession(user);
        session.status = res.status;
        resolve(res);
      } catch (e) {
        reject(e);
      }
    }, reject);
  });
}

const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Đăng nhập bằng Google. App cài trên màn hình chính dùng chuyển trang thay cho cửa sổ bật lên. */
export async function signIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  if (standalone()) {
    await signInWithRedirect(auth, provider);
    return null;
  }
  const res = await signInWithPopup(auth, provider);
  return openSession(res.user).then((r) => {
    session.status = r.status;
    return r;
  });
}

export async function logOut() {
  await signOut(auth);
  session.status = 'signed-out';
  session.ident = null;
  session.store = null;
  session.backend = null;
  // Xoá dữ liệu đã lưu trong máy để người khác dùng máy này không xem được.
  try {
    await fs.terminate(db);
    await fs.clearIndexedDbPersistence(db);
  } catch { /* bỏ qua */ }
}

/** Người đang dùng, lấy lại từ tài liệu members mới nhất (chủ nhà có thể vừa đổi nhà được giao). */
function currentIdent() {
  if (!session.ident) return null;
  if (session.ident.owner) return session.ident;
  const member = session.store.get('members', session.email);
  if (!member) return session.ident;
  if (member.active !== true) return null;
  session.ident = identFrom(session.email, member);
  return session.ident;
}

/** Gọi một chức năng /api/...: trả về {status, body} như máy chủ cũ. */
export async function handle(method, url, body) {
  if (!session.backend) return { status: 401, body: { error: 'Vui lòng đăng nhập để truy cập.' } };
  return session.backend.handle(method, url, body, currentIdent());
}

/** Tải phần dữ liệu thay đổi từ máy chủ; trả về số tài liệu mới. */
export async function sync() {
  if (!session.store) return 0;
  return session.store.sync();
}

export function onWriteError(fn) {
  errorListeners.add(fn);
  return () => errorListeners.delete(fn);
}

export const info = () => ({ email: session.email, name: session.name, local: LOCAL });

// Chạy thử trên máy với trình giả lập: đăng nhập không cần cửa sổ Google, VD nhatroTest.signIn('chu@nha.test').
if (LOCAL) {
  window.nhatroTest = {
    async signIn(email) {
      const { signInWithCredential } = await import('../vendor/firebase/firebase-auth.js');
      const cred = GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true, name: email }));
      await signInWithCredential(auth, cred);
      location.reload();
    },
  };
}
