"""Lớp truy cập cơ sở dữ liệu SQLite cho App Quản Lý Nhà Trọ."""
import copy
import datetime
import json
import re
import sqlite3
import threading
import unicodedata
from contextlib import contextmanager
from pathlib import Path

# Phiên bản 2: quản lý nhiều nhà trọ (bảng properties, phòng thuộc từng nhà).
SCHEMA_VERSION = 2

PROPERTIES_SQL = """
CREATE TABLE IF NOT EXISTS properties (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    code       TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- mã ngắn, VD "VP", dùng trong nội dung chuyển khoản
    address    TEXT NOT NULL DEFAULT '',
    phone      TEXT NOT NULL DEFAULT '',
    owner      TEXT NOT NULL DEFAULT '',
    settings   TEXT NOT NULL DEFAULT '{}',            -- JSON: prices, services, bank, invoice
    active     INTEGER NOT NULL DEFAULT 1,
    sort       INTEGER NOT NULL DEFAULT 0,
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
)
"""

ROOMS_SQL = """
CREATE TABLE IF NOT EXISTS {name} (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    property_id INTEGER NOT NULL REFERENCES properties(id),
    code        TEXT NOT NULL COLLATE NOCASE,
    name        TEXT NOT NULL DEFAULT '',
    floor       TEXT NOT NULL DEFAULT '',
    area        REAL,
    rent        INTEGER NOT NULL DEFAULT 0,
    services    TEXT,                -- JSON: danh sách id dịch vụ áp dụng; NULL = tất cả
    elec_start  REAL,                -- chỉ số điện ban đầu (khi chưa có hoá đơn)
    water_start REAL,                -- chỉ số nước ban đầu
    note        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    UNIQUE (property_id, code)       -- mã phòng chỉ cần không trùng trong cùng một nhà
)
"""

SCHEMA_SQL = f"""
CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT
);

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    ip         TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

{PROPERTIES_SQL};

{ROOMS_SQL.format(name='rooms')};
CREATE INDEX IF NOT EXISTS idx_rooms_property ON rooms(property_id);

CREATE TABLE IF NOT EXISTS tenants (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id        INTEGER NOT NULL REFERENCES rooms(id),
    name           TEXT NOT NULL,
    phone          TEXT NOT NULL DEFAULT '',
    id_number      TEXT NOT NULL DEFAULT '',
    birth_date     TEXT,
    hometown       TEXT NOT NULL DEFAULT '',
    vehicle        TEXT NOT NULL DEFAULT '',
    occupants      INTEGER NOT NULL DEFAULT 1,
    start_date     TEXT,
    end_date       TEXT,
    deposit        INTEGER NOT NULL DEFAULT 0,
    status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','left')),
    move_out_date  TEXT,
    deposit_refund INTEGER,
    note           TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_tenants_room ON tenants(room_id);

CREATE TABLE IF NOT EXISTS invoices (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id      INTEGER NOT NULL REFERENCES rooms(id),
    tenant_id    INTEGER REFERENCES tenants(id),
    tenant_name  TEXT NOT NULL DEFAULT '',
    period       TEXT NOT NULL,          -- YYYY-MM
    issue_date   TEXT NOT NULL,          -- YYYY-MM-DD
    elec_old     REAL,
    elec_new     REAL,
    elec_price   INTEGER NOT NULL DEFAULT 0,
    water_old    REAL,
    water_new    REAL,
    water_price  INTEGER NOT NULL DEFAULT 0,
    rent         INTEGER NOT NULL DEFAULT 0,
    rent_note    TEXT NOT NULL DEFAULT '',
    fees         TEXT NOT NULL DEFAULT '[]',  -- JSON [{{name, amount, detail}}]
    adjust       INTEGER NOT NULL DEFAULT 0,  -- giảm trừ (âm) / phụ thu (dương)
    adjust_note  TEXT NOT NULL DEFAULT '',
    elec_amount  INTEGER NOT NULL DEFAULT 0,
    water_amount INTEGER NOT NULL DEFAULT 0,
    fees_amount  INTEGER NOT NULL DEFAULT 0,
    rounding     INTEGER NOT NULL DEFAULT 0,
    total        INTEGER NOT NULL DEFAULT 0,
    note         TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_invoices_room ON invoices(room_id, period);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant ON invoices(tenant_id);

CREATE TABLE IF NOT EXISTS payments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id    INTEGER NOT NULL REFERENCES rooms(id),
    tenant_id  INTEGER REFERENCES tenants(id),
    invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
    date       TEXT NOT NULL,
    amount     INTEGER NOT NULL,
    method     TEXT NOT NULL DEFAULT '',
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_payments_tenant ON payments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);

CREATE TABLE IF NOT EXISTS transactions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    date        TEXT NOT NULL,
    type        TEXT NOT NULL CHECK (type IN ('thu','chi')),
    property_id INTEGER REFERENCES properties(id),   -- NULL = khoản chung của nhiều nhà
    room_id     INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
    category    TEXT NOT NULL DEFAULT 'Khác',
    content     TEXT NOT NULL DEFAULT '',
    amount      INTEGER NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);

-- Tài khoản người quản lý (chủ nhà đăng nhập bằng mã PIN hoặc dùng trên máy chạy app).
CREATE TABLE IF NOT EXISTS users (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    name         TEXT NOT NULL,
    username     TEXT NOT NULL UNIQUE COLLATE NOCASE,
    pass_hash    TEXT NOT NULL,
    pass_salt    TEXT NOT NULL,
    role         TEXT NOT NULL DEFAULT 'manager',
    property_ids TEXT NOT NULL DEFAULT '[]',      -- các nhà được giao (JSON)
    phone        TEXT NOT NULL DEFAULT '',
    active       INTEGER NOT NULL DEFAULT 1,
    last_login   TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Nhật ký: ai làm gì, lúc nào.
CREATE TABLE IF NOT EXISTS activity (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    at          TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    user_id     INTEGER,                         -- NULL = chủ nhà
    actor       TEXT NOT NULL DEFAULT '',
    action      TEXT NOT NULL,
    entity      TEXT NOT NULL DEFAULT '',
    entity_id   INTEGER,
    property_id INTEGER,
    summary     TEXT NOT NULL DEFAULT '',
    ip          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_activity_at ON activity(at);

-- Người quản lý nộp tiền mặt đã thu cho chủ nhà.
CREATE TABLE IF NOT EXISTS handovers (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id),
    amount       INTEGER NOT NULL CHECK (amount > 0),
    date         TEXT NOT NULL,
    note         TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed')),
    confirmed_at TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_handovers_user ON handovers(user_id);

-- Chỉ số điện nước đã ghi nhưng chưa lập hoá đơn. Ghi trên điện thoại ở nhà trọ thì máy tính ở nhà
-- cũng thấy ngay. Xoá khi phòng đã có hoá đơn của tháng đó.
CREATE TABLE IF NOT EXISTS readings (
    room_id    INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    period     TEXT NOT NULL,                    -- tháng của hoá đơn sẽ lập, VD 2026-12
    elec_old   TEXT,                             -- NULL = lấy số mới của hoá đơn trước
    elec_new   TEXT,
    water_old  TEXT,
    water_new  TEXT,
    updated_by INTEGER,                          -- NULL = chủ nhà
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (room_id, period)
);
"""

# Cột được thêm vào bảng cũ khi nâng cấp (bảng, cột, kiểu). Chạy mỗi lần mở dữ liệu.
EXTRA_COLUMNS = [
    ('sessions', 'user_id', 'INTEGER'),          # NULL = phiên của chủ nhà
    ('payments', 'created_by', 'INTEGER'),       # người thu (NULL = chủ nhà)
    ('invoices', 'created_by', 'INTEGER'),
    ('transactions', 'created_by', 'INTEGER'),
]

# Chỉ mục trên các cột có thể vừa được thêm (tạo sau khi đã đủ cột).
POST_SQL = """
CREATE INDEX IF NOT EXISTS idx_transactions_property ON transactions(property_id);
"""

DATA_TABLES = ('payments', 'invoices', 'transactions', 'tenants', 'rooms')

# Cài đặt dùng chung cho mọi nhà.
DEFAULT_SETTINGS = {
    'categories': ['Tiền phòng', 'Tiền điện nước', 'Tiền cọc', 'Sửa chữa',
                   'Mua sắm', 'Lương nhân viên', 'Khác'],
    'alerts': {'contract_days': 30},
    'remote': {'enabled': False, 'pin_hash': '', 'pin_salt': ''},
}

# Cài đặt riêng của từng nhà.
DEFAULT_TRANSFER_NOTE = '{nha} {phong} T{thang}'
DEFAULT_PROPERTY_SETTINGS = {
    'prices': {'electricity': 3500, 'water': 15000},
    'services': [
        {'id': 'internet', 'name': 'Internet', 'price': 25000, 'per': 'room'},
        {'id': 'rac', 'name': 'Rác', 'price': 20000, 'per': 'room'},
    ],
    'bank': {'bin': '', 'bank_name': '', 'account': '', 'holder': ''},
    'invoice': {
        'rounding': 'none',
        'footer': 'Vui lòng thanh toán trước ngày 15. Xin cảm ơn!',
        'show_qr': True,
        'transfer_note': DEFAULT_TRANSFER_NOTE,
    },
}
PROPERTY_SETTING_KEYS = tuple(DEFAULT_PROPERTY_SETTINGS)
DEFAULT_PROPERTY_NAME = 'Nhà trọ của tôi'

# Từ chung chung, bỏ qua khi tạo mã ngắn từ tên nhà.
_GENERIC_WORDS = {'nha', 'tro', 'homes', 'home', 'house', 'phong', 'can', 'ho', 'khu', 'cua', 'toi',
                  'so', 'hkd', 'kinh', 'doanh'}


def ascii_fold(value):
    value = unicodedata.normalize('NFD', str(value or '')).replace('đ', 'd').replace('Đ', 'D')
    return ''.join(c for c in value if unicodedata.category(c) != 'Mn')


def code_from_name(name, taken=()):
    """Gợi ý mã ngắn cho nhà từ tên, VD "Hoa Mai Homes" -> "HM", "Nhà 2" -> "N2"."""
    words = re.findall(r'[a-z0-9]+', ascii_fold(name).lower())
    core = [w for w in words if w not in _GENERIC_WORDS]
    if not core:
        base = 'N'
    elif len(core) == 1:
        base = core[0] if core[0].isdigit() else core[0][:3]
    else:
        base = ''.join(w[0] for w in core[:3])
    base = base.upper()[:5]
    if base.isdigit():
        base = 'N' + base
    taken_upper = {str(t).upper() for t in taken}
    if base == 'N' or base in taken_upper:
        m = re.match(r'^(.*?)(\d+)$', base)
        prefix, n = (m.group(1), int(m.group(2)) + 1) if m else (base, 1 if base == 'N' else 2)
        while f'{prefix}{n}' in taken_upper:
            n += 1
        base = f'{prefix}{n}'
    return base[:6]


def merge_property_settings(raw):
    """Ghép cài đặt riêng của một nhà với giá trị mặc định."""
    result = copy.deepcopy(DEFAULT_PROPERTY_SETTINGS)
    if isinstance(raw, str):
        try:
            raw = json.loads(raw or '{}')
        except ValueError:
            raw = {}
    if not isinstance(raw, dict):
        return result
    for key, value in raw.items():
        if key not in result:
            continue
        if isinstance(result[key], dict) and isinstance(value, dict):
            result[key].update(value)
        elif isinstance(result[key], list) and isinstance(value, list):
            result[key] = value
    return result


class SchemaTooNew(RuntimeError):
    pass


class Database:
    """Một kết nối SQLite dùng chung, mọi truy cập đi qua khoá `lock`."""

    def __init__(self, path):
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.conn = sqlite3.connect(str(self.path), check_same_thread=False, timeout=30)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute('PRAGMA foreign_keys = ON')
        self.upgraded_from = None
        self.init_schema()

    # ---------- khởi tạo & nâng cấp ----------
    def _tables(self):
        return {r[0] for r in self.conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}

    def _columns(self, table):
        return {r[1] for r in self.conn.execute(f'PRAGMA table_info({table})')}

    def init_schema(self):
        with self.lock:
            tables = self._tables()
            if 'meta' in tables:
                row = self.conn.execute("SELECT value FROM meta WHERE key = 'schema_version'").fetchone()
                if row and str(row[0]).isdigit() and int(row[0]) > SCHEMA_VERSION:
                    raise SchemaTooNew('Dữ liệu này được tạo bởi phiên bản app mới hơn. '
                                       'Vui lòng dùng phiên bản app mới nhất.')
            if 'rooms' in tables and 'property_id' not in self._columns('rooms'):
                self._migrate_single_property()
            self.conn.executescript(SCHEMA_SQL)
            for table, column, decl in EXTRA_COLUMNS:
                if column not in self._columns(table):
                    self.conn.execute(f'ALTER TABLE {table} ADD COLUMN {column} {decl}')
            self.conn.executescript(POST_SQL)
            if not self.conn.execute('SELECT id FROM properties LIMIT 1').fetchone():
                self.conn.execute('INSERT INTO properties (name, code, settings) VALUES (?, ?, ?)',
                                  (DEFAULT_PROPERTY_NAME, 'N1', '{}'))
            self.conn.execute("INSERT INTO meta(key, value) VALUES('schema_version', ?) "
                              "ON CONFLICT(key) DO UPDATE SET value = excluded.value", (str(SCHEMA_VERSION),))
            self.conn.commit()

    def _backup_before_upgrade(self):
        stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
        dest = self.path.parent / 'backups' / f'nhatro-{stamp}-truoc-nang-cap.db'
        self.backup_to(dest)
        return dest

    def _migrate_single_property(self):
        """Nâng cấp dữ liệu một nhà (phiên bản 1) lên nhiều nhà: dữ liệu cũ thành nhà thứ nhất."""
        c = self.conn
        c.commit()
        self.upgraded_from = 1
        self._backup_before_upgrade()
        old = {}
        if 'settings' in self._tables():
            for row in c.execute('SELECT key, value FROM settings'):
                try:
                    old[row[0]] = json.loads(row[1])
                except (TypeError, ValueError):
                    pass
        prop = old.get('property') if isinstance(old.get('property'), dict) else {}
        psettings = {k: old[k] for k in PROPERTY_SETTING_KEYS if k in old}
        inv = psettings.get('invoice')
        if isinstance(inv, dict) and inv.get('transfer_note', '{phong} T{thang}') in ('', '{phong} T{thang}'):
            inv['transfer_note'] = DEFAULT_TRANSFER_NOTE   # thêm mã nhà để phân biệt tiền của từng nhà
        name = str(prop.get('name') or '').strip() or DEFAULT_PROPERTY_NAME
        code = code_from_name(name)
        c.execute('PRAGMA foreign_keys = OFF')
        try:
            c.execute('BEGIN')
            c.execute(PROPERTIES_SQL)
            c.execute('INSERT INTO properties (id, name, code, address, phone, owner, settings) '
                      'VALUES (1, ?, ?, ?, ?, ?, ?)',
                      (name, code, str(prop.get('address') or ''), str(prop.get('phone') or ''),
                       str(prop.get('owner') or ''), json.dumps(psettings, ensure_ascii=False)))
            # SQLite không bỏ được ràng buộc UNIQUE(code) cũ, nên dựng lại bảng phòng.
            c.execute(ROOMS_SQL.format(name='rooms_new'))
            c.execute('INSERT INTO rooms_new (id, property_id, code, name, floor, area, rent, services, '
                      'elec_start, water_start, note, created_at, updated_at) '
                      'SELECT id, 1, code, name, floor, area, rent, services, elec_start, water_start, note, '
                      'created_at, updated_at FROM rooms')
            c.execute('DROP TABLE rooms')
            c.execute('ALTER TABLE rooms_new RENAME TO rooms')
            if 'property_id' not in self._columns('transactions'):
                c.execute('ALTER TABLE transactions ADD COLUMN property_id INTEGER REFERENCES properties(id)')
            c.execute('UPDATE transactions SET property_id = 1')
            c.execute("DELETE FROM settings WHERE key IN ('property', 'prices', 'services', 'bank', 'invoice')")
            bad = c.execute('PRAGMA foreign_key_check').fetchall()
            if bad:
                raise RuntimeError(f'Dữ liệu có liên kết bị lỗi nên chưa nâng cấp được: {[tuple(b) for b in bad[:5]]}')
            c.execute("INSERT INTO meta(key, value) VALUES('schema_version', '2') "
                      "ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            notice = {'from': 1, 'property': name, 'code': code,
                      'at': datetime.datetime.now().isoformat(timespec='minutes')}
            c.execute("INSERT INTO meta(key, value) VALUES('upgrade_notice', ?) "
                      "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                      (json.dumps(notice, ensure_ascii=False),))
            c.commit()
        except BaseException:
            c.rollback()
            raise
        finally:
            c.execute('PRAGMA foreign_keys = ON')

    # ---------- truy vấn ----------
    def q(self, sql, params=()):
        with self.lock:
            return [dict(r) for r in self.conn.execute(sql, params).fetchall()]

    def q1(self, sql, params=()):
        with self.lock:
            row = self.conn.execute(sql, params).fetchone()
            return dict(row) if row else None

    def x(self, sql, params=()):
        """Thực thi câu lệnh ghi (nên gọi bên trong `transaction()`)."""
        with self.lock:
            cur = self.conn.execute(sql, params)
            return cur.lastrowid

    @contextmanager
    def transaction(self):
        with self.lock:
            try:
                yield self
                self.conn.commit()
            except BaseException:
                self.conn.rollback()
                raise

    # ---------- cài đặt chung ----------
    def get_settings(self):
        """Trả về cài đặt chung (ghép với giá trị mặc định)."""
        result = copy.deepcopy(DEFAULT_SETTINGS)
        for row in self.q('SELECT key, value FROM settings'):
            if row['key'] not in result:
                continue
            try:
                value = json.loads(row['value'])
            except (TypeError, ValueError):
                continue
            if isinstance(result.get(row['key']), dict) and isinstance(value, dict):
                result[row['key']].update(value)
            else:
                result[row['key']] = value
        return result

    def set_setting(self, key, value):
        self.x('INSERT INTO settings(key, value) VALUES(?, ?) '
               'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
               (key, json.dumps(value, ensure_ascii=False)))

    def get_meta(self, key, default=None):
        row = self.q1('SELECT value FROM meta WHERE key = ?', (key,))
        return row['value'] if row else default

    def set_meta(self, key, value):
        self.x('INSERT INTO meta(key, value) VALUES(?, ?) '
               'ON CONFLICT(key) DO UPDATE SET value = excluded.value', (key, value))

    # ---------- nhà trọ ----------
    def properties(self):
        rows = self.q('SELECT * FROM properties ORDER BY active DESC, sort, id')
        for p in rows:
            p['settings'] = merge_property_settings(p['settings'])
            p['active'] = bool(p['active'])
        return rows

    def get_property(self, property_id):
        p = self.q1('SELECT * FROM properties WHERE id = ?', (property_id,))
        if p:
            p['settings'] = merge_property_settings(p['settings'])
            p['active'] = bool(p['active'])
        return p

    def property_settings(self, property_id):
        p = self.get_property(property_id)
        return p['settings'] if p else merge_property_settings({})

    def room_settings(self, room_id):
        row = self.q1('SELECT property_id FROM rooms WHERE id = ?', (room_id,))
        return self.property_settings(row['property_id'] if row else None)

    def set_property_settings(self, property_id, values):
        """Lưu một hoặc nhiều nhóm cài đặt riêng (prices, services, bank, invoice) của nhà."""
        row = self.q1('SELECT settings FROM properties WHERE id = ?', (property_id,))
        try:
            current = json.loads(row['settings'] or '{}') if row else {}
        except ValueError:
            current = {}
        for key, value in values.items():
            if key in PROPERTY_SETTING_KEYS:
                current[key] = value
        self.x("UPDATE properties SET settings = ?, updated_at = datetime('now','localtime') WHERE id = ?",
               (json.dumps(current, ensure_ascii=False), property_id))

    # ---------- tài khoản người quản lý ----------
    @staticmethod
    def _user_row(u, private=False):
        if not u:
            return u
        try:
            ids = json.loads(u.get('property_ids') or '[]')
        except ValueError:
            ids = []
        u['property_ids'] = [int(i) for i in ids if isinstance(i, int) or str(i).isdigit()]
        u['active'] = bool(u['active'])
        if not private:
            u.pop('pass_hash', None)
            u.pop('pass_salt', None)
        return u

    def users(self):
        return [self._user_row(u) for u in self.q('SELECT * FROM users ORDER BY active DESC, name COLLATE NOCASE, id')]

    def get_user(self, user_id, private=False):
        return self._user_row(self.q1('SELECT * FROM users WHERE id = ?', (user_id,)), private)

    def find_user(self, username):
        return self._user_row(self.q1('SELECT * FROM users WHERE username = ? COLLATE NOCASE', (username,)), True)

    # ---------- sao lưu / khôi phục ----------
    def backup_to(self, dest_path):
        dest_path = Path(dest_path)
        dest_path.parent.mkdir(parents=True, exist_ok=True)
        with self.lock:
            dst = sqlite3.connect(str(dest_path))
            try:
                self.conn.backup(dst)
            finally:
                dst.close()

    def restore_from(self, src_path):
        with self.lock:
            src = sqlite3.connect(str(src_path))
            try:
                src.backup(self.conn)
            finally:
                src.close()
            self.conn.execute('PRAGMA foreign_keys = ON')
            self.init_schema()

    def wipe_property(self, property_id):
        """Xoá dữ liệu nghiệp vụ của một nhà (giữ thông tin và cài đặt của nhà). Gọi trong transaction."""
        room_ids = [r['id'] for r in self.q('SELECT id FROM rooms WHERE property_id = ?', (property_id,))]
        if room_ids:
            marks = ','.join('?' for _ in room_ids)
            self.x(f'DELETE FROM payments WHERE room_id IN ({marks})', room_ids)
            self.x(f'DELETE FROM invoices WHERE room_id IN ({marks})', room_ids)
            self.x(f'DELETE FROM tenants WHERE room_id IN ({marks})', room_ids)
            self.x(f'DELETE FROM transactions WHERE room_id IN ({marks})', room_ids)
        self.x('DELETE FROM transactions WHERE property_id = ?', (property_id,))
        self.x('DELETE FROM rooms WHERE property_id = ?', (property_id,))


def backup_schema_version(path):
    """Phiên bản dữ liệu của một file sao lưu (1 nếu là bản cũ chưa ghi phiên bản)."""
    try:
        conn = sqlite3.connect(f'file:{path}?mode=ro', uri=True)
        try:
            row = conn.execute("SELECT value FROM meta WHERE key = 'schema_version'").fetchone()
        finally:
            conn.close()
    except sqlite3.DatabaseError:
        return 1
    return int(row[0]) if row and str(row[0]).isdigit() else 1


def validate_backup_file(path):
    """Kiểm tra file .db có phải bản sao lưu hợp lệ của app không."""
    try:
        conn = sqlite3.connect(f'file:{path}?mode=ro', uri=True)
        try:
            names = {r[0] for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()}
        finally:
            conn.close()
    except sqlite3.DatabaseError:
        return False
    return {'rooms', 'tenants', 'invoices', 'payments', 'transactions', 'settings'} <= names
