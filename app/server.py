#!/usr/bin/env python3
"""
App Quản Lý Nhà Trọ — máy chủ chạy trên máy tính của bạn.
Chỉ dùng thư viện chuẩn của Python 3 (không cần cài thêm gì).

Cách chạy:
    python3 app/server.py                      # chạy và tự mở trình duyệt
    python3 app/server.py --no-browser         # chỉ chạy máy chủ
    python3 app/server.py --import-excel FILE  # nhập dữ liệu từ file Excel cũ
"""
import argparse
import collections
import datetime
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import shutil
import socket
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(APP_DIR))

from db import (DEFAULT_TRANSFER_NOTE, PROPERTY_SETTING_KEYS, SCHEMA_VERSION, Database,  # noqa: E402
                SchemaTooNew, ascii_fold, backup_schema_version, code_from_name, merge_property_settings,
                validate_backup_file)
from logic import (ApiError, PAYMENT_METHODS, ROUNDING_MODES, calc_invoice,  # noqa: E402
                   check_readings, compute_state, date_str, fmt_money, integer,
                   normalize_fees, period_label, period_str, real, tenant_balance, text)
import xlsx_export  # noqa: E402
import xlsx_import  # noqa: E402

APP_VERSION = '2.1.0'
ROOT_DIR = APP_DIR.parent
DATA_DIR = ROOT_DIR / 'data'
BACKUP_DIR = DATA_DIR / 'backups'
STATIC_DIR = APP_DIR / 'static'
DEFAULT_PORT = 8686

MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
}
CSP = ("default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
       "script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; "
       "base-uri 'none'; form-action 'self'")


class AppContext:
    db: Database = None
    data_dir = DATA_DIR
    backup_dir = BACKUP_DIR
    port = DEFAULT_PORT
    bound_host = '127.0.0.1'
    failed_logins = {}
    allowed_hosts = set()   # tên miền được phép thêm (tham số --allow-host)
    keep_awake = None
    server_mode = False     # chạy trên máy chủ: không tin máy chạy app, ai cũng phải đăng nhập
    failed_all = []         # các lần đăng nhập sai gần đây (mọi địa chỉ)
    server = None           # máy chủ HTTP đang chạy (để tự tắt khi mở bản mới)
    db_id = ''              # dấu nhận biết file dữ liệu đang dùng (không lộ đường dẫn)


APP = AppContext()


def db():
    return APP.db


# ---------------------------------------------------------------------------
# Tiện ích
# ---------------------------------------------------------------------------
class Response:
    def __init__(self, status=200, body=b'', content_type='application/octet-stream',
                 filename=None, headers=None):
        self.status = status
        self.body = body
        self.content_type = content_type
        self.filename = filename
        self.headers = headers or []

    @classmethod
    def json(cls, obj, status=200, headers=None):
        body = json.dumps(obj, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        return cls(status, body, 'application/json; charset=utf-8', headers=headers)

    def send(self, handler):
        handler.send_response(self.status)
        handler.send_header('Content-Type', self.content_type)
        handler.send_header('Content-Length', str(len(self.body)))
        handler.send_header('Cache-Control', 'no-store')
        handler.send_header('X-Content-Type-Options', 'nosniff')
        if self.filename:
            handler.send_header('Content-Disposition', f'attachment; filename="{self.filename}"')
        for key, value in self.headers:
            handler.send_header(key, value)
        handler.end_headers()
        handler.wfile.write(self.body)


ROUTES = []


def route(method, pattern, local_only=False, nolock=False, owner_only=False):
    """Đăng ký một API.
    local_only: chỉ dùng trên máy chạy app (ở chế độ máy chủ: chủ nhà đã đăng nhập);
    owner_only: chỉ chủ nhà, người quản lý không dùng được;
    nolock: không cần khoá dữ liệu (không đọc/ghi CSDL)."""
    def decorator(fn):
        ROUTES.append((method, re.compile('^' + pattern + '$'), fn,
                       {'local_only': local_only, 'nolock': nolock, 'owner_only': owner_only}))
        return fn
    return decorator


class Ctx:
    def __init__(self, handler, query, ident=None):
        self.handler = handler
        self.query = query
        self.local = handler.trusted_local()          # đang dùng trên chính máy chạy app
        self.ip = handler.client_ip()
        ident = ident or {'owner': self.local, 'user': None}
        self.user = ident.get('user')                  # None = chủ nhà
        self.is_owner = bool(ident.get('owner'))
        # Được dùng các chức năng của máy chạy app (sao lưu, khôi phục, nhập Excel, mở cho điện thoại)
        self.can_local = self.local or (APP.server_mode and self.is_owner)
        self._body = None

    @property
    def user_id(self):
        return self.user['id'] if self.user else None

    @property
    def actor(self):
        return self.user['name'] if self.user else 'Chủ nhà'

    def allow(self, property_id):
        """Người đang dùng có quyền với nhà này không; không có thì báo lỗi 403."""
        if self.is_owner:
            return True
        if self.user and property_id is not None and int(property_id) in self.user['property_ids']:
            return True
        if property_id is None:
            raise ApiError(403, 'Chỉ chủ nhà mới ghi được khoản chung của các nhà.')
        raise ApiError(403, 'Bạn không được giao quản lý nhà này.')

    def owner_only(self):
        if not self.is_owner:
            raise ApiError(403, 'Chỉ chủ nhà mới làm được việc này.')

    def own_or_owner(self, created_by, what):
        """Người quản lý chỉ sửa được khoản do chính mình ghi."""
        if not self.is_owner and created_by != self.user_id:
            raise ApiError(403, f'Bạn chỉ sửa được {what} do chính bạn ghi.')

    def raw(self, max_size=2 * 1024 * 1024):
        if self._body is None:
            try:
                length = int(self.handler.headers.get('Content-Length') or 0)
            except ValueError:
                raise ApiError(400, 'Content-Length không hợp lệ.') from None
            if length > max_size:
                raise ApiError(413, 'Dữ liệu gửi lên quá lớn.')
            self._body = self.handler.rfile.read(length) if length > 0 else b''
        return self._body

    def json(self):
        raw = self.raw()
        if not raw:
            return {}
        try:
            data = json.loads(raw.decode('utf-8'))
        except (UnicodeDecodeError, ValueError):
            raise ApiError(400, 'Dữ liệu gửi lên không hợp lệ.') from None
        if not isinstance(data, dict):
            raise ApiError(400, 'Dữ liệu gửi lên không hợp lệ.')
        return data

    def arg(self, name, default=None):
        values = self.query.get(name)
        return values[0] if values else default


def insert(table, data):
    cols = ', '.join(data)
    marks = ', '.join('?' for _ in data)
    return db().x(f'INSERT INTO {table} ({cols}) VALUES ({marks})', tuple(data.values()))


def update(table, row_id, data, touch=True):
    sets = ', '.join(f'{k} = ?' for k in data)
    if touch:
        sets += ", updated_at = datetime('now','localtime')"
    db().x(f'UPDATE {table} SET {sets} WHERE id = ?', (*data.values(), row_id))


def get_or_404(table, row_id, label):
    row = db().q1(f'SELECT * FROM {table} WHERE id = ?', (row_id,))
    if not row:
        raise ApiError(404, f'Không tìm thấy {label}.')
    return row


def room_property_id(room_id):
    row = db().q1('SELECT property_id FROM rooms WHERE id = ?', (room_id,))
    return row['property_id'] if row else None


def hash_pin(pin, salt_hex):
    return hashlib.pbkdf2_hmac('sha256', pin.encode('utf-8'), bytes.fromhex(salt_hex), 200_000).hex()


def lan_ips():
    ips = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('10.255.255.255', 1))  # không gửi gói tin nào, chỉ để lấy IP nội bộ
            ips.add(s.getsockname()[0])
    except OSError:
        pass
    result = []
    for ip in ips:
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            continue
        if addr.is_private and not addr.is_loopback and not addr.is_link_local:
            result.append(ip)
    return sorted(result)


def remote_enabled():
    """Có cho thiết bị khác đăng nhập không (chế độ máy chủ luôn cho phép)."""
    return APP.server_mode or bool(db().get_settings()['remote'].get('enabled'))


# ---------------------------------------------------------------------------
# Dùng app khi đi xa: Tailscale (mạng riêng ảo miễn phí giữa máy tính và điện thoại)
# ---------------------------------------------------------------------------
TAILSCALE_NET = ipaddress.ip_network('100.64.0.0/10')
_TS_CACHE = {'at': 0.0, 'info': None}
_TS_LOCK = threading.Lock()


def _in_tailnet(ip):
    try:
        return ipaddress.ip_address(ip) in TAILSCALE_NET
    except ValueError:
        return False


def _run(cmd, timeout=3):
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError, ValueError):
        return None
    return out.stdout if out.returncode == 0 else None


def _tailscale_cli():
    found = shutil.which('tailscale')
    if found:
        return found
    for path in ('/Applications/Tailscale.app/Contents/MacOS/Tailscale',
                 r'C:\Program Files\Tailscale\tailscale.exe'):
        if os.path.exists(path):
            return path
    return None


def _interface_ipv4s():
    """Các địa chỉ IPv4 của máy (đọc từ ifconfig, ip hoặc ipconfig)."""
    for cmd in (['ifconfig'], ['ip', '-4', '-o', 'addr'], ['ipconfig']):
        if not shutil.which(cmd[0]):
            continue
        out = _run(cmd)
        if out:
            return set(re.findall(r'(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])', out))
    return set()


def tailscale_info(max_age=60):
    """Địa chỉ Tailscale (100.x.y.z) và tên MagicDNS của máy này, nếu máy có cài Tailscale.
    Kết quả được nhớ 60 giây để không phải chạy lệnh liên tục."""
    with _TS_LOCK:
        now = time.monotonic()
        if _TS_CACHE['info'] is not None and now - _TS_CACHE['at'] < max_age:
            return _TS_CACHE['info']
        info = {'installed': False, 'ips': [], 'dns': None}
        cli = _tailscale_cli()
        if cli:
            info['installed'] = True
            out = _run([cli, 'status', '--json'], timeout=4)
            try:
                st = json.loads(out) if out else {}
            except ValueError:
                st = {}
            if st.get('BackendState') == 'Running':
                me = st.get('Self') or {}
                info['ips'] = [ip for ip in (me.get('TailscaleIPs') or []) if _in_tailnet(ip)]
                info['dns'] = (me.get('DNSName') or '').rstrip('.').lower() or None
            if not info['ips']:
                info['ips'] = sorted(ip for ip in _interface_ipv4s() if _in_tailnet(ip))
        _TS_CACHE.update(at=now, info=info)
        return info


def tailscale_names():
    """Tên máy trên Tailscale (đã biết), dùng khi kiểm tra Host. Không chạy lệnh nào ở đây."""
    info = _TS_CACHE['info'] or {}
    dns = info.get('dns')
    return {dns, dns.split('.')[0]} if dns else set()


def tailscale_urls(port):
    info = tailscale_info()
    urls = [f'http://{info["dns"]}:{port}'] if info['dns'] else []
    return urls + [f'http://{ip}:{port}' for ip in info['ips']]


class KeepAwake:
    """Giữ máy tính không tự ngủ trong khi cho điện thoại truy cập app.
    macOS dùng lệnh caffeinate, Windows dùng SetThreadExecutionState."""

    def __init__(self):
        self.proc = None
        self.win_stop = None

    @staticmethod
    def supported():
        if sys.platform == 'darwin':
            return bool(shutil.which('caffeinate'))
        return sys.platform == 'win32'

    @property
    def active(self):
        if self.proc is not None:
            return self.proc.poll() is None
        return self.win_stop is not None

    def start(self):
        if self.active or not self.supported():
            return
        try:
            if sys.platform == 'darwin':
                # -i: không ngủ khi để yên; -s: không ngủ khi đang cắm sạc; -w: tự thôi khi app tắt
                self.proc = subprocess.Popen(['caffeinate', '-i', '-s', '-w', str(os.getpid())],
                                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                             stderr=subprocess.DEVNULL)
            else:
                self.win_stop = threading.Event()
                threading.Thread(target=self._windows_hold, args=(self.win_stop,), daemon=True).start()
        except OSError:
            self.proc = None
            self.win_stop = None

    def stop(self):
        if self.proc is not None:
            if self.proc.poll() is None:
                self.proc.terminate()
                try:
                    self.proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    pass
            self.proc = None
        if self.win_stop is not None:
            self.win_stop.set()
            self.win_stop = None

    @staticmethod
    def _windows_hold(stop):
        import ctypes
        es_continuous, es_system_required = 0x80000000, 0x00000001
        kernel = ctypes.windll.kernel32
        kernel.SetThreadExecutionState(es_continuous | es_system_required)
        stop.wait()
        kernel.SetThreadExecutionState(es_continuous)


APP.keep_awake = KeepAwake()


def today():
    return datetime.date.today().isoformat()


def money(n):
    return f'{fmt_money(n)} đ'


def room_label(room):
    """Mã phòng kèm mã nhà khi có từ hai nhà trở lên, VD "VP P01"."""
    if isinstance(room, int):
        room = db().q1('SELECT * FROM rooms WHERE id = ?', (room,))
    if not room:
        return ''
    if db().q1('SELECT COUNT(*) AS n FROM properties')['n'] > 1:
        p = db().q1('SELECT code FROM properties WHERE id = ?', (room['property_id'],))
        if p:
            return f'{p["code"]} {room["code"]}'
    return room['code']


def log_activity(ctx, action, entity, entity_id=None, property_id=None, summary=''):
    """Ghi nhật ký hoạt động (ai, làm gì, lúc nào). Gọi bên trong transaction của thao tác."""
    db().x('INSERT INTO activity(user_id, actor, action, entity, entity_id, property_id, summary, ip) '
           'VALUES(?, ?, ?, ?, ?, ?, ?, ?)',
           (ctx.user_id, ctx.actor, action, entity, entity_id, property_id, (summary or '')[:300], ctx.ip or ''))


ACTIVITY_KEEP = 20000   # giữ chừng này dòng nhật ký gần nhất


def prune_activity():
    with db().transaction():
        db().x('DELETE FROM activity WHERE id <= (SELECT MAX(id) FROM activity) - ?', (ACTIVITY_KEEP,))


# ---------------------------------------------------------------------------
# Sao lưu tự động
# ---------------------------------------------------------------------------
def make_backup(reason):
    stamp = datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
    path = APP.backup_dir / f'nhatro-{stamp}-{reason}.db'
    db().backup_to(path)
    prune_backups()
    return path


def prune_backups():
    if not APP.backup_dir.exists():
        return
    groups = {}
    for f in APP.backup_dir.glob('nhatro-*.db'):
        kind = 'auto' if f.name.endswith('-tu-dong.db') else 'manual'
        groups.setdefault(kind, []).append(f)
    limits = {'auto': 30, 'manual': 20}
    for kind, files in groups.items():
        files.sort(key=lambda p: p.name, reverse=True)
        for old in files[limits[kind]:]:
            try:
                old.unlink()
            except OSError:
                pass


def latest_backup():
    if not APP.backup_dir.exists():
        return None
    files = sorted(APP.backup_dir.glob('nhatro-*.db'), key=lambda p: p.stat().st_mtime, reverse=True)
    return files[0] if files else None


def auto_backup_if_due():
    try:
        if not db().q1('SELECT id FROM rooms LIMIT 1'):
            return
        autos = sorted(APP.backup_dir.glob('nhatro-*-tu-dong.db'), key=lambda p: p.stat().st_mtime) \
            if APP.backup_dir.exists() else []
        if autos and time.time() - autos[-1].stat().st_mtime < 20 * 3600:
            return
        make_backup('tu-dong')
    except Exception:  # sao lưu lỗi không được làm sập app
        traceback.print_exc()


def backup_loop():
    while True:
        auto_backup_if_due()
        try:
            prune_activity()
        except Exception:  # noqa: BLE001 - dọn nhật ký không được làm dừng việc sao lưu
            traceback.print_exc()
        time.sleep(3600)


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------
class Handler(BaseHTTPRequestHandler):
    server_version = 'NhaTro/' + APP_VERSION

    def log_request(self, code='-', size='-'):
        if os.environ.get('NHATRO_DEBUG'):
            super().log_request(code, size)

    def log_error(self, fmt, *args):
        if os.environ.get('NHATRO_DEBUG'):
            super().log_error(fmt, *args)

    def do_GET(self):
        self.dispatch('GET')

    def do_POST(self):
        self.dispatch('POST')

    def do_PUT(self):
        self.dispatch('PUT')

    def do_DELETE(self):
        self.dispatch('DELETE')

    # --- bảo mật ---
    def is_local(self):
        ip = self.client_address[0]
        return ip in ('127.0.0.1', '::1') or ip.startswith('::ffff:127.')

    def trusted_local(self):
        """Máy chạy app được tin là chủ nhà, trừ khi chạy ở chế độ máy chủ."""
        return self.is_local() and not APP.server_mode

    def client_ip(self):
        ip = self.client_address[0]
        if APP.server_mode and self.is_local():
            fwd = (self.headers.get('X-Forwarded-For') or '').split(',')[0].strip()
            if fwd:
                return fwd[:64]
        return ip

    def identity(self):
        """Ai đang dùng app: {'owner': True} là chủ nhà, {'owner': False, 'user': ...} là người quản lý,
        None là chưa đăng nhập."""
        if self.trusted_local():
            return {'owner': True, 'user': None}
        if not remote_enabled():
            return None
        token = self.session_token()
        if not token:
            return None
        row = db().q1('SELECT user_id FROM sessions WHERE token_hash = ?',
                      (hashlib.sha256(token.encode()).hexdigest(),))
        if not row:
            return None
        if row['user_id'] is None:
            return {'owner': True, 'user': None}
        user = db().get_user(row['user_id'])
        if not user or not user['active']:
            return None
        return {'owner': False, 'user': user}

    def host_ok(self):
        host = (self.headers.get('Host') or '').strip().lower()
        if not host:
            return False
        if host.startswith('['):
            hostname = host[1:host.find(']')] if ']' in host else ''
        elif host.count(':') == 1:
            hostname = host.split(':')[0]
        else:
            hostname = host
        if hostname in ('localhost', '127.0.0.1', '::1') or hostname.endswith('.local'):
            return True
        # Tailscale: tên MagicDNS (*.ts.net hoặc tên ngắn của máy này) và dải địa chỉ 100.64.0.0/10
        if hostname.endswith('.ts.net') or hostname in tailscale_names() or hostname in APP.allowed_hosts:
            return True
        try:
            addr = ipaddress.ip_address(hostname)
        except ValueError:
            return False
        return addr.is_private or addr.is_loopback or addr in TAILSCALE_NET

    def session_token(self):
        cookie = self.headers.get('Cookie') or ''
        for part in cookie.split(';'):
            name, _, value = part.strip().partition('=')
            if name == 'nt_session' and value:
                return value
        return None


    # --- điều phối ---
    def dispatch(self, method):
        try:
            if not self.host_ok():
                return Response.json({'error': 'Truy cập không hợp lệ.'}, 403).send(self)
            parsed = urllib.parse.urlsplit(self.path)
            path = urllib.parse.unquote(parsed.path)
            if path.startswith('/api/'):
                return self.handle_api(method, path, urllib.parse.parse_qs(parsed.query))
            if method != 'GET':
                return Response.json({'error': 'Phương thức không được hỗ trợ.'}, 405).send(self)
            return self.serve_static(path)
        except ApiError as e:
            payload = {'error': e.message}
            if getattr(e, 'extra', None):
                payload.update(e.extra)
            try:
                Response.json(payload, e.status).send(self)
            except (BrokenPipeError, ConnectionResetError):
                pass
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:  # lỗi không mong muốn
            traceback.print_exc()
            try:
                Response.json({'error': f'Lỗi máy chủ: {e}'}, 500).send(self)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def handle_api(self, method, path, query):
        if method in ('POST', 'PUT', 'DELETE') and self.headers.get('X-App') != 'nhatro':
            raise ApiError(403, 'Yêu cầu không hợp lệ.')
        public = path in ('/api/ping', '/api/login', '/api/session')
        ident = self.identity()
        if ident is None and not public:
            raise ApiError(401, 'Vui lòng đăng nhập để truy cập.')
        owner = bool(ident and ident['owner'])
        for m, rx, fn, opts in ROUTES:
            if m != method:
                continue
            match = rx.match(path)
            if not match:
                continue
            if opts['local_only'] and not (self.trusted_local() or (APP.server_mode and owner)):
                raise ApiError(403, 'Chức năng này chỉ dùng được trên máy tính chạy app.')
            if opts['owner_only'] and not owner:
                raise ApiError(403, 'Chỉ chủ nhà mới làm được việc này.')
            ctx = Ctx(self, query, ident)
            if opts['nolock']:
                result = fn(ctx, *match.groups())
            else:
                with db().lock:
                    result = fn(ctx, *match.groups())
            if isinstance(result, Response):
                result.send(self)
            else:
                Response.json(result if result is not None else {'ok': True}).send(self)
            return
        raise ApiError(404, 'Không tìm thấy chức năng yêu cầu.')

    def serve_static(self, path):
        if path in ('', '/'):
            path = '/index.html'
        root = STATIC_DIR.resolve()
        target = (STATIC_DIR / path.lstrip('/')).resolve()
        if root not in target.parents or not target.is_file():
            target = root / 'index.html' if '.' not in path.rsplit('/', 1)[-1] else None
            if target is None or not target.is_file():
                return Response(404, 'Không tìm thấy'.encode('utf-8'), 'text/plain; charset=utf-8').send(self)
        body = target.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', MIME_TYPES.get(target.suffix, 'application/octet-stream'))
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('Referrer-Policy', 'no-referrer')
        if target.suffix == '.html':
            self.send_header('Content-Security-Policy', CSP)
            self.send_header('X-Frame-Options', 'DENY')
        self.end_headers()
        self.wfile.write(body)


# ---------------------------------------------------------------------------
# API: chung
# ---------------------------------------------------------------------------
@route('GET', '/api/ping')
def api_ping(ctx):
    return {'app': 'nhatro', 'version': APP_VERSION, 'db': APP.db_id}


@route('POST', '/api/shutdown', local_only=True)
def api_shutdown(ctx):
    """Tắt app. Bản mới gọi lệnh này khi mở lên mà thấy một bản khác vẫn đang chạy."""
    if not ctx.handler.trusted_local():
        raise ApiError(403, 'Chỉ tắt được app ngay trên máy tính đang chạy app.')
    if APP.server is None:
        raise ApiError(409, 'App đang khởi động, hãy thử lại sau giây lát.')
    print('\nMột bản app khác vừa được mở nên bản này tự tắt. Bạn có thể đóng cửa sổ này.', flush=True)
    threading.Thread(target=APP.server.shutdown, daemon=True).start()
    return {'ok': True}


@route('GET', '/api/session')
def api_session(ctx):
    ident = ctx.handler.identity()
    return {
        'local': ctx.local,
        'remote_enabled': remote_enabled(),
        'server_mode': APP.server_mode,
        'authenticated': ident is not None,
        'has_managers': bool(db().q1('SELECT id FROM users WHERE active = 1 LIMIT 1')),
    }


def login_failed(ctx, now):
    APP.failed_logins.setdefault(ctx.ip, []).append(now)
    APP.failed_all.append(now)


_DUMMY_SALT = secrets.token_hex(16)


@route('POST', '/api/login')
def api_login(ctx):
    """Chủ nhà đăng nhập bằng mã PIN; người quản lý đăng nhập bằng tên đăng nhập và mật khẩu."""
    now = time.time()
    APP.failed_logins[ctx.ip] = [t for t in APP.failed_logins.get(ctx.ip, []) if now - t < 300]
    APP.failed_all = [t for t in APP.failed_all if now - t < 300]
    if len(APP.failed_logins[ctx.ip]) >= 5 or len(APP.failed_all) >= 30:
        raise ApiError(429, 'Nhập sai quá nhiều lần. Vui lòng thử lại sau 5 phút.')
    if not remote_enabled():
        raise ApiError(403, 'Chưa bật truy cập từ điện thoại trong Cài đặt.')
    b = ctx.json()
    username = text(b.get('username'), 50)
    if username:
        password = str(b.get('password') or '')
        user = db().find_user(username)
        # Vẫn tính băm khi không có tài khoản để thời gian trả lời như nhau.
        digest = hash_pin(password, user['pass_salt'] if user else _DUMMY_SALT)
        if not (user and user['active'] and password and hmac.compare_digest(digest, user['pass_hash'])):
            login_failed(ctx, now)
            raise ApiError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.')
        user_id, name = user['id'], user['name']
    else:
        remote = db().get_settings()['remote']
        if not remote.get('pin_hash'):
            raise ApiError(403, 'Chủ nhà chưa đặt mã PIN.')
        pin = str(b.get('pin') or '').strip()
        if not pin or not hmac.compare_digest(hash_pin(pin, remote['pin_salt']), remote['pin_hash']):
            login_failed(ctx, now)
            raise ApiError(401, 'Mã PIN không đúng.')
        user_id, name = None, 'Chủ nhà'
    APP.failed_logins.pop(ctx.ip, None)
    token = secrets.token_urlsafe(32)
    with db().transaction():
        db().x('INSERT INTO sessions(token_hash, ip, user_agent, user_id) VALUES(?, ?, ?, ?)',
               (hashlib.sha256(token.encode()).hexdigest(), ctx.ip,
                text(ctx.handler.headers.get('User-Agent'), 200), user_id))
        if user_id:
            db().x("UPDATE users SET last_login = datetime('now','localtime') WHERE id = ?", (user_id,))
        ctx.user = {'id': user_id, 'name': name} if user_id else None
        log_activity(ctx, 'dang-nhap', 'session', summary=f'{name} đăng nhập')
    secure = '; Secure' if (ctx.handler.headers.get('X-Forwarded-Proto') or '').lower() == 'https' else ''
    cookie = f'nt_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={60 * 60 * 24 * 60}{secure}'
    return Response.json({'ok': True}, headers=[('Set-Cookie', cookie)])


@route('POST', '/api/logout')
def api_logout(ctx):
    token = ctx.handler.session_token()
    if token:
        with db().transaction():
            db().x('DELETE FROM sessions WHERE token_hash = ?', (hashlib.sha256(token.encode()).hexdigest(),))
    return Response.json({'ok': True}, headers=[('Set-Cookie', 'nt_session=; Path=/; Max-Age=0')])


@route('GET', '/api/state')
def api_state(ctx):
    state = compute_state(db())
    # Chỉ số điện nước đang ghi dở (bỏ các phòng đã có hoá đơn của tháng đó).
    invoiced = {(i['room_id'], i['period']) for i in state['invoices']}
    state['readings'] = [r for r in db().q('SELECT * FROM readings ORDER BY period, room_id')
                         if (r['room_id'], r['period']) not in invoiced]
    settings = db().get_settings()
    remote = settings.pop('remote', {})
    state['properties'] = db().properties()
    people = [{'id': u['id'], 'name': u['name']} for u in db().users()
              if ctx.is_owner or set(u['property_ids']) & set(ctx.user['property_ids'])]
    if ctx.is_owner:
        settings['remote'] = {'enabled': bool(remote.get('enabled')), 'has_pin': bool(remote.get('pin_hash'))}
        state['users'] = db().users()
        state['handovers'] = db().q('SELECT * FROM handovers ORDER BY date DESC, id DESC')
        state['cash'] = cash_summary()
    else:
        # Người quản lý chỉ thấy dữ liệu các nhà được giao.
        state = filter_state(state, set(ctx.user['property_ids']))
        state['users'] = []
        state['handovers'] = db().q('SELECT * FROM handovers WHERE user_id = ? ORDER BY date DESC, id DESC',
                                    (ctx.user_id,))
        state['cash'] = cash_summary([ctx.user_id])
    state['people'] = people
    state['settings'] = settings
    backup = latest_backup()
    state['meta'] = {
        'version': APP_VERSION,
        'upgrade_notice': json.loads(db().get_meta('upgrade_notice') or 'null') if ctx.is_owner else None,
        'today': today(),
        'local': ctx.can_local,
        'server_mode': APP.server_mode,
        'user': {'id': ctx.user_id, 'name': ctx.actor, 'role': 'owner' if ctx.is_owner else 'manager',
                 'property_ids': ctx.user['property_ids'] if ctx.user else None,
                 'username': ctx.user['username'] if ctx.user else None},
        'data_dir': str(APP.data_dir) if ctx.is_owner else '',
        'last_backup': datetime.datetime.fromtimestamp(backup.stat().st_mtime).isoformat(timespec='minutes')
        if backup and ctx.is_owner else None,
        'import_report': json.loads(db().get_meta('import_report') or 'null') if ctx.is_owner else None,
    }
    return state


@route('GET', '/api/network', nolock=True)
def api_network(ctx):
    ips = lan_ips()
    ts = tailscale_info()
    return {
        'port': APP.port,
        'listening_lan': APP.bound_host != '127.0.0.1',
        'ips': ips,
        'urls': [f'http://{ip}:{APP.port}' for ip in ips],
        'tailscale': {'installed': ts['installed'], 'urls': tailscale_urls(APP.port)},
        'keep_awake': {'supported': KeepAwake.supported(), 'active': APP.keep_awake.active},
    }


# ---------------------------------------------------------------------------
# API: phòng
# ---------------------------------------------------------------------------
def parse_room(b, existing=None):
    code = text(b.get('code'), 20)
    if not code:
        raise ApiError(400, 'Vui lòng nhập mã phòng.')
    property_id = integer(b.get('property_id'), 'nhà')
    if property_id is None:
        if existing:
            property_id = existing['property_id']
        else:
            active = db().q('SELECT id FROM properties WHERE active = 1')
            if len(active) != 1:
                raise ApiError(400, 'Vui lòng chọn nhà cho phòng này.')
            property_id = active[0]['id']
    if not db().q1('SELECT id FROM properties WHERE id = ?', (property_id,)):
        raise ApiError(400, 'Nhà không tồn tại.')
    services = b.get('services')
    if services is not None:
        if not isinstance(services, list):
            raise ApiError(400, 'Danh sách dịch vụ không hợp lệ.')
        services = [text(s, 40) for s in services if text(s, 40)]
    return {
        'property_id': property_id,
        'code': code,
        'name': text(b.get('name'), 100) or code,
        'floor': text(b.get('floor'), 30),
        'area': real(b.get('area'), 'diện tích', minimum=0),
        'rent': integer(b.get('rent'), 'giá thuê', minimum=0, default=0),
        'services': json.dumps(services, ensure_ascii=False) if services is not None else None,
        'elec_start': real(b.get('elec_start'), 'chỉ số điện ban đầu', minimum=0),
        'water_start': real(b.get('water_start'), 'chỉ số nước ban đầu', minimum=0),
        'note': text(b.get('note'), 1000),
    }


def room_code_taken(property_id, code, exclude_id=None):
    sql = 'SELECT id FROM rooms WHERE property_id = ? AND code = ? COLLATE NOCASE'
    params = [property_id, code]
    if exclude_id:
        sql += ' AND id != ?'
        params.append(exclude_id)
    if db().q1(sql, params):
        p = db().get_property(property_id)
        raise ApiError(409, f'Nhà {p["name"]} đã có phòng "{code}".')


@route('POST', '/api/rooms', owner_only=True)
def api_room_create(ctx):
    data = parse_room(ctx.json())
    ctx.allow(data['property_id'])
    with db().transaction():
        room_code_taken(data['property_id'], data['code'])
        new_id = insert('rooms', data)
        log_activity(ctx, 'them', 'room', new_id, data['property_id'], f'Thêm phòng {room_label(new_id)}')
    return {'id': new_id}


@route('PUT', r'/api/rooms/(\d+)', owner_only=True)
def api_room_update(ctx, room_id):
    room_id = int(room_id)
    existing = get_or_404('rooms', room_id, 'phòng')
    ctx.allow(existing['property_id'])
    data = parse_room(ctx.json(), existing)
    if data['property_id'] != existing['property_id']:
        ctx.allow(data['property_id'])
        if db().q1('SELECT id FROM invoices WHERE room_id = ? LIMIT 1', (room_id,)):
            raise ApiError(400, f'Phòng {existing["code"]} đã có hoá đơn nên không chuyển sang nhà khác được.')
    with db().transaction():
        room_code_taken(data['property_id'], data['code'], room_id)
        update('rooms', room_id, data)
        db().x('UPDATE transactions SET property_id = ? WHERE room_id = ?', (data['property_id'], room_id))
        log_activity(ctx, 'sua', 'room', room_id, data['property_id'], f'Sửa thông tin phòng {room_label(room_id)}')
    return {'ok': True}


@route('DELETE', r'/api/rooms/(\d+)', owner_only=True)
def api_room_delete(ctx, room_id):
    room_id = int(room_id)
    room = get_or_404('rooms', room_id, 'phòng')
    ctx.allow(room['property_id'])
    if db().q1('SELECT id FROM tenants WHERE room_id = ? LIMIT 1', (room_id,)):
        raise ApiError(409, f'Phòng {room["code"]} đã có người thuê (hoặc lịch sử thuê) nên không thể xoá.')
    if db().q1('SELECT id FROM invoices WHERE room_id = ? LIMIT 1', (room_id,)):
        raise ApiError(409, f'Phòng {room["code"]} đã có hoá đơn nên không thể xoá.')
    label = room_label(room)
    with db().transaction():
        db().x('DELETE FROM payments WHERE room_id = ?', (room_id,))
        db().x('UPDATE transactions SET room_id = NULL WHERE room_id = ?', (room_id,))
        db().x('DELETE FROM rooms WHERE id = ?', (room_id,))
        log_activity(ctx, 'xoa', 'room', room_id, room['property_id'], f'Xoá phòng {label}')
    return {'ok': True}


# ---------------------------------------------------------------------------
# API: người thuê
# ---------------------------------------------------------------------------
def parse_tenant(b):
    room_id = integer(b.get('room_id'), 'phòng', required=True)
    if not db().q1('SELECT id FROM rooms WHERE id = ?', (room_id,)):
        raise ApiError(400, 'Phòng không tồn tại.')
    name = text(b.get('name'), 100)
    if not name:
        raise ApiError(400, 'Vui lòng nhập họ tên người thuê.')
    start = date_str(b.get('start_date'), 'ngày bắt đầu hợp đồng')
    end = date_str(b.get('end_date'), 'ngày kết thúc hợp đồng')
    if start and end and end < start:
        raise ApiError(400, 'Ngày kết thúc hợp đồng phải sau ngày bắt đầu.')
    data = {
        'room_id': room_id,
        'name': name,
        'phone': text(b.get('phone'), 30),
        'id_number': text(b.get('id_number'), 30),
        'birth_date': date_str(b.get('birth_date'), 'ngày sinh'),
        'hometown': text(b.get('hometown'), 200),
        'vehicle': text(b.get('vehicle'), 100),
        'occupants': integer(b.get('occupants'), 'số người ở', minimum=1, default=1),
        'start_date': start,
        'end_date': end,
        'deposit': integer(b.get('deposit'), 'tiền cọc', minimum=0, default=0),
        'note': text(b.get('note'), 2000),
    }
    if 'status' in b:
        status = text(b.get('status'), 10)
        if status not in ('active', 'left'):
            raise ApiError(400, 'Trạng thái không hợp lệ.')
        data['status'] = status
        if status == 'active':
            data['move_out_date'] = None
            data['deposit_refund'] = None
        else:
            data['move_out_date'] = date_str(b.get('move_out_date'), 'ngày trả phòng') or today()
            data['deposit_refund'] = integer(b.get('deposit_refund'), 'tiền hoàn cọc', minimum=0)
    return data


@route('POST', '/api/tenants')
def api_tenant_create(ctx):
    data = parse_tenant(ctx.json())
    pid = room_property_id(data['room_id'])
    ctx.allow(pid)
    with db().transaction():
        new_id = insert('tenants', data)
        log_activity(ctx, 'them', 'tenant', new_id, pid,
                     f'Thêm người thuê {data["name"]} vào phòng {room_label(data["room_id"])}')
    return {'id': new_id}


@route('PUT', r'/api/tenants/(\d+)')
def api_tenant_update(ctx, tenant_id):
    tenant_id = int(tenant_id)
    old = get_or_404('tenants', tenant_id, 'người thuê')
    ctx.allow(room_property_id(old['room_id']))
    data = parse_tenant(ctx.json())
    pid = room_property_id(data['room_id'])
    ctx.allow(pid)
    with db().transaction():
        update('tenants', tenant_id, data)
        moved = f', chuyển sang phòng {room_label(data["room_id"])}' if data['room_id'] != old['room_id'] else ''
        log_activity(ctx, 'sua', 'tenant', tenant_id, pid, f'Sửa thông tin người thuê {data["name"]}{moved}')
    return {'ok': True}


@route('DELETE', r'/api/tenants/(\d+)', owner_only=True)
def api_tenant_delete(ctx, tenant_id):
    tenant_id = int(tenant_id)
    t = get_or_404('tenants', tenant_id, 'người thuê')
    ctx.allow(room_property_id(t['room_id']))
    if db().q1('SELECT id FROM invoices WHERE tenant_id = ? LIMIT 1', (tenant_id,)) or \
            db().q1('SELECT id FROM payments WHERE tenant_id = ? LIMIT 1', (tenant_id,)):
        raise ApiError(409, f'{t["name"]} đã có hoá đơn/thanh toán nên không thể xoá. '
                            'Hãy dùng chức năng "Trả phòng" để lưu lại lịch sử.')
    with db().transaction():
        db().x('DELETE FROM tenants WHERE id = ?', (tenant_id,))
        log_activity(ctx, 'xoa', 'tenant', tenant_id, room_property_id(t['room_id']),
                     f'Xoá người thuê {t["name"]} (phòng {room_label(t["room_id"])})')
    return {'ok': True}


@route('POST', r'/api/tenants/(\d+)/moveout')
def api_tenant_moveout(ctx, tenant_id):
    tenant_id = int(tenant_id)
    t = get_or_404('tenants', tenant_id, 'người thuê')
    ctx.allow(room_property_id(t['room_id']))
    if t['status'] == 'left':
        raise ApiError(400, 'Người thuê này đã trả phòng.')
    b = ctx.json()
    date = date_str(b.get('date'), 'ngày trả phòng', required=True)
    if t['start_date'] and date < t['start_date']:
        start = datetime.date.fromisoformat(t['start_date']).strftime('%d/%m/%Y')
        raise ApiError(400, f'Ngày trả phòng phải từ ngày vào ở ({start}) trở đi.')
    apply_deposit = integer(b.get('apply_deposit'), 'số tiền trừ cọc', minimum=0, default=0)
    refund = integer(b.get('refund'), 'số tiền hoàn cọc', minimum=0, default=0)
    record_forfeit = bool(b.get('record_forfeit'))
    note = text(b.get('note'), 500)
    if apply_deposit + refund > t['deposit']:
        raise ApiError(400, 'Tiền trừ cọc cộng tiền hoàn cọc vượt quá số tiền cọc.')
    balance = tenant_balance(db(), tenant_id)
    if apply_deposit > max(balance, 0):
        raise ApiError(400, f'Số tiền trừ cọc lớn hơn công nợ hiện tại ({fmt_money(max(balance, 0))}đ).')
    forfeit = t['deposit'] - apply_deposit - refund
    room = get_or_404('rooms', t['room_id'], 'phòng')
    with db().transaction():
        if apply_deposit > 0:
            insert('payments', {
                'room_id': t['room_id'], 'tenant_id': tenant_id, 'invoice_id': None, 'date': date,
                'amount': apply_deposit, 'method': 'Trừ cọc', 'note': 'Trừ tiền cọc khi trả phòng',
                'created_by': ctx.user_id})
        if forfeit > 0 and record_forfeit:
            insert('transactions', {
                'date': date, 'type': 'thu', 'property_id': room['property_id'], 'room_id': t['room_id'],
                'category': 'Tiền cọc',
                'content': f'Giữ lại tiền cọc khi trả phòng {room["code"]} - {t["name"]}',
                'amount': forfeit, 'note': note, 'created_by': ctx.user_id})
        log = f'Trả phòng ngày {datetime.date.fromisoformat(date).strftime("%d/%m/%Y")}'
        if note:
            log += f': {note}'
        new_note = (t['note'] + '\n' if t['note'] else '') + log
        update('tenants', tenant_id, {'status': 'left', 'move_out_date': date,
                                      'deposit_refund': refund, 'note': new_note[:2000]})
        log_activity(ctx, 'tra-phong', 'tenant', tenant_id, room['property_id'],
                     f'{t["name"]} trả phòng {room_label(room)}')
    return {'ok': True}


# ---------------------------------------------------------------------------
# API: hoá đơn
# ---------------------------------------------------------------------------
def parse_invoice(b, existing=None):
    room_id = integer(b.get('room_id'), 'phòng', required=True)
    room = db().q1('SELECT * FROM rooms WHERE id = ?', (room_id,))
    if not room:
        raise ApiError(400, 'Phòng không tồn tại.')
    settings = db().property_settings(room['property_id'])
    tenant_id = integer(b.get('tenant_id'), 'người thuê')
    tenant_name = text(b.get('tenant_name'), 100)
    if tenant_id:
        t = db().q1('SELECT * FROM tenants WHERE id = ?', (tenant_id,))
        if not t:
            raise ApiError(400, 'Người thuê không tồn tại.')
        same_as_before = existing is not None and existing['tenant_id'] == tenant_id
        if t['room_id'] != room_id and not same_as_before:
            raise ApiError(400, f'{t["name"]} không thuộc phòng {room["code"]}.')
        tenant_name = t['name']
    inv = {
        'room_id': room_id,
        'tenant_id': tenant_id,
        'tenant_name': tenant_name,
        'period': period_str(b.get('period')),
        'issue_date': date_str(b.get('issue_date'), 'ngày lập hoá đơn', required=True),
        'elec_old': real(b.get('elec_old'), 'chỉ số điện cũ', minimum=0),
        'elec_new': real(b.get('elec_new'), 'chỉ số điện mới', minimum=0),
        'elec_price': integer(b.get('elec_price'), 'đơn giá điện', minimum=0, default=0),
        'water_old': real(b.get('water_old'), 'chỉ số nước cũ', minimum=0),
        'water_new': real(b.get('water_new'), 'chỉ số nước mới', minimum=0),
        'water_price': integer(b.get('water_price'), 'đơn giá nước', minimum=0, default=0),
        'rent': integer(b.get('rent'), 'tiền phòng', minimum=0, default=0),
        'rent_note': text(b.get('rent_note'), 200),
        'fees': normalize_fees(b.get('fees')),
        'adjust': integer(b.get('adjust'), 'giảm trừ / phụ thu', default=0),
        'adjust_note': text(b.get('adjust_note'), 200),
        'note': text(b.get('note'), 1000),
    }
    check_readings(inv['elec_old'], inv['elec_new'], f'điện phòng {room["code"]}')
    check_readings(inv['water_old'], inv['water_new'], f'nước phòng {room["code"]}')
    amounts = calc_invoice(inv, settings['invoice'].get('rounding', 'none'))
    if existing is not None and amounts['total'] - amounts['rounding'] == existing['total'] - existing['rounding']:
        # Sửa ghi chú, ngày lập... không làm đổi số tiền: giữ cách làm tròn lúc lập hoá đơn,
        # kể cả khi cài đặt làm tròn đã đổi sau đó.
        amounts['rounding'] = existing['rounding']
        amounts['total'] = existing['total']
    if amounts['total'] < 0:
        raise ApiError(400, f'Tổng tiền hoá đơn phòng {room["code"]} không được âm.')
    inv.update(amounts)
    inv['fees'] = json.dumps(inv['fees'], ensure_ascii=False)
    inv['_room_code'] = room['code']
    inv['_property_id'] = room['property_id']
    return inv


def find_duplicate(inv, exclude_id=None):
    sql = 'SELECT id FROM invoices WHERE period = ? AND room_id = ?'
    params = [inv['period'], inv['room_id']]
    if inv['tenant_id']:
        sql += ' AND tenant_id = ?'
        params.append(inv['tenant_id'])
    if exclude_id:
        sql += ' AND id != ?'
        params.append(exclude_id)
    return db().q1(sql, params)


@route('POST', '/api/invoices')
def api_invoice_create(ctx):
    b = ctx.json()
    items = b.get('items') if isinstance(b.get('items'), list) else [b]
    if not items:
        raise ApiError(400, 'Không có hoá đơn nào để lưu.')
    if len(items) > 500:
        raise ApiError(400, 'Quá nhiều hoá đơn trong một lần lưu.')
    parsed = []
    for item in items:
        if not isinstance(item, dict):
            raise ApiError(400, 'Dữ liệu hoá đơn không hợp lệ.')
        inv = parse_invoice(item)
        ctx.allow(inv['_property_id'])
        if not item.get('allow_duplicate') and find_duplicate(inv):
            err = ApiError(409, f'Phòng {inv["_room_code"]} đã có hoá đơn tháng {period_label(inv["period"])}.')
            err.extra = {'code': 'duplicate'}
            raise err
        parsed.append(inv)
    ids = []
    with db().transaction():
        for inv in parsed:
            inv.pop('_room_code', None)
            pid = inv.pop('_property_id', None)
            inv['created_by'] = ctx.user_id
            new_id = insert('invoices', inv)
            ids.append(new_id)
            # Số điện nước ghi dở của phòng đã nằm trong hoá đơn: bỏ bản nháp.
            db().x('DELETE FROM readings WHERE room_id = ? AND period = ?', (inv['room_id'], inv['period']))
            log_activity(ctx, 'them', 'invoice', new_id, pid,
                         f'Lập hoá đơn tháng {period_label(inv["period"])} phòng {room_label(inv["room_id"])}: '
                         f'{money(inv["total"])}')
    return {'ids': ids}


READING_FIELDS = ('elec_old', 'elec_new', 'water_old', 'water_new')


@route('PUT', '/api/readings')
def api_readings_save(ctx):
    """Lưu chỉ số điện nước đang ghi của một phòng (chưa lập hoá đơn), để thiết bị khác cũng thấy.
    Chỉ đổi các ô có trong `values`; null = bỏ ô đó (số cũ thì dùng lại số của hoá đơn trước)."""
    b = ctx.json()
    room_id = integer(b.get('room_id'), 'phòng', required=True)
    period = period_str(b.get('period'))
    property_id = room_property_id(room_id)
    if property_id is None:
        raise ApiError(404, 'Phòng không tồn tại.')
    ctx.allow(property_id)
    values = b.get('values')
    if not isinstance(values, dict) or not any(f in values for f in READING_FIELDS):
        raise ApiError(400, 'Không có chỉ số nào để lưu.')
    if db().q1('SELECT id FROM invoices WHERE room_id = ? AND period = ?', (room_id, period)):
        err = ApiError(409, f'Phòng {room_label(room_id)} đã có hoá đơn tháng {period_label(period)}.')
        err.extra = {'code': 'invoiced'}
        raise err
    old = db().q1('SELECT * FROM readings WHERE room_id = ? AND period = ?', (room_id, period))
    row = {f: (old[f] if old else None) for f in READING_FIELDS}
    for f in READING_FIELDS:
        if f in values:
            v = values[f]
            row[f] = None if v is None else re.sub(r'[\x00-\x1f\x7f]', '', str(v)).strip()[:20]
    with db().transaction():
        if all(row[f] in (None, '') for f in READING_FIELDS):
            db().x('DELETE FROM readings WHERE room_id = ? AND period = ?', (room_id, period))
            saved = None
        else:
            db().x('INSERT INTO readings (room_id, period, elec_old, elec_new, water_old, water_new, updated_by, updated_at) '
                   "VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now','localtime')) "
                   'ON CONFLICT(room_id, period) DO UPDATE SET elec_old = excluded.elec_old, '
                   'elec_new = excluded.elec_new, water_old = excluded.water_old, water_new = excluded.water_new, '
                   'updated_by = excluded.updated_by, updated_at = excluded.updated_at',
                   (room_id, period, row['elec_old'], row['elec_new'], row['water_old'], row['water_new'],
                    ctx.user_id))
            saved = db().q1('SELECT * FROM readings WHERE room_id = ? AND period = ?', (room_id, period))
    return {'reading': saved}


@route('PUT', r'/api/invoices/(\d+)')
def api_invoice_update(ctx, invoice_id):
    invoice_id = int(invoice_id)
    existing = get_or_404('invoices', invoice_id, 'hoá đơn')
    ctx.allow(room_property_id(existing['room_id']))
    b = ctx.json()
    inv = parse_invoice(b, existing)
    pid = inv.pop('_property_id')
    ctx.allow(pid)
    inv.pop('_room_code', None)
    with db().transaction():
        update('invoices', invoice_id, inv)
        db().x('DELETE FROM readings WHERE room_id = ? AND period = ?', (inv['room_id'], inv['period']))
        # giữ thanh toán gắn đúng người thuê / phòng của hoá đơn
        db().x('UPDATE payments SET room_id = ?, tenant_id = ? WHERE invoice_id = ?',
               (inv['room_id'], inv['tenant_id'], invoice_id))
        change = f' (trước đây {money(existing["total"])})' if existing['total'] != inv['total'] else ''
        log_activity(ctx, 'sua', 'invoice', invoice_id, pid,
                     f'Sửa hoá đơn tháng {period_label(inv["period"])} phòng {room_label(inv["room_id"])}: '
                     f'{money(inv["total"])}{change}')
    return {'ok': True}


@route('DELETE', r'/api/invoices/(\d+)', owner_only=True)
def api_invoice_delete(ctx, invoice_id):
    invoice_id = int(invoice_id)
    existing = get_or_404('invoices', invoice_id, 'hoá đơn')
    ctx.allow(room_property_id(existing['room_id']))
    pays = db().q1('SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM payments WHERE invoice_id = ?',
                   (invoice_id,))
    keep = ctx.arg('keep_payments') == '1'
    if pays['n'] and not keep and ctx.arg('with_payments') != '1':
        err = ApiError(409, f'Hoá đơn đã có {pays["n"]} lần thu tiền ({fmt_money(pays["s"])} đ).')
        err.extra = {'code': 'has_payments', 'count': pays['n'], 'amount': pays['s']}
        raise err
    with db().transaction():
        if keep:
            # Giữ tiền đã thu trong tài khoản của người thuê / phòng; tiền tự trừ vào hoá đơn khác.
            db().x('UPDATE payments SET invoice_id = NULL WHERE invoice_id = ?', (invoice_id,))
        else:
            db().x('DELETE FROM payments WHERE invoice_id = ?', (invoice_id,))
        db().x('DELETE FROM invoices WHERE id = ?', (invoice_id,))
        extra = ''
        if pays['n']:
            extra = ', giữ lại tiền đã thu' if keep else f', xoá cả {pays["n"]} lần thu tiền'
        log_activity(ctx, 'xoa', 'invoice', invoice_id, room_property_id(existing['room_id']),
                     f'Xoá hoá đơn tháng {period_label(existing["period"])} phòng {room_label(existing["room_id"])}: '
                     f'{money(existing["total"])}{extra}')
    return {'ok': True}


# ---------------------------------------------------------------------------
# API: thanh toán
# ---------------------------------------------------------------------------
def parse_payment_fields(b):
    method = text(b.get('method'), 30)
    if method not in PAYMENT_METHODS:
        method = 'Khác'
    return {
        'date': date_str(b.get('date'), 'ngày thu', required=True),
        'amount': integer(b.get('amount'), 'số tiền', required=True, minimum=1),
        'method': method,
        'note': text(b.get('note'), 500),
    }


@route('POST', '/api/payments')
def api_payment_create(ctx):
    b = ctx.json()
    invoice_id = integer(b.get('invoice_id'), 'hoá đơn')
    inv = None
    if invoice_id:
        inv = get_or_404('invoices', invoice_id, 'hoá đơn')
        room_id, tenant_id = inv['room_id'], inv['tenant_id']
    else:
        room_id = integer(b.get('room_id'), 'phòng', required=True)
        get_or_404('rooms', room_id, 'phòng')
        tenant_id = integer(b.get('tenant_id'), 'người thuê')
        if tenant_id:
            get_or_404('tenants', tenant_id, 'người thuê')
    pid = room_property_id(room_id)
    ctx.allow(pid)
    data = parse_payment_fields(b)
    waive = integer(b.get('waive'), 'số tiền miễn giảm', minimum=0, default=0)
    with db().transaction():
        new_id = insert('payments', {'room_id': room_id, 'tenant_id': tenant_id,
                                     'invoice_id': invoice_id, **data, 'created_by': ctx.user_id})
        what = f' hoá đơn tháng {period_label(inv["period"])}' if inv else ''
        log_activity(ctx, 'thu', 'payment', new_id, pid,
                     f'Thu {money(data["amount"])} phòng {room_label(room_id)}{what}'
                     f'{" (" + data["method"] + ")" if data["method"] else ""}'
                     f'{", miễn giảm " + money(min(waive, inv["total"])) if waive and inv else ""}')
        if waive and inv:
            waive = min(waive, inv['total'])
            note = (inv['adjust_note'] + '; ' if inv['adjust_note'] else '') + \
                f'Miễn giảm {fmt_money(waive)} đ khi thu tiền'
            db().x("UPDATE invoices SET adjust = adjust - ?, total = total - ?, adjust_note = ?, "
                   "updated_at = datetime('now','localtime') WHERE id = ?",
                   (waive, waive, note[:200], invoice_id))
    return {'id': new_id}


@route('PUT', r'/api/payments/(\d+)')
def api_payment_update(ctx, payment_id):
    payment_id = int(payment_id)
    pay = get_or_404('payments', payment_id, 'khoản thu')
    pid = room_property_id(pay['room_id'])
    ctx.allow(pid)
    ctx.own_or_owner(pay['created_by'], 'khoản thu')
    data = parse_payment_fields(ctx.json())
    with db().transaction():
        update('payments', payment_id, data, touch=False)
        change = f' (trước đây {money(pay["amount"])})' if pay['amount'] != data['amount'] else ''
        log_activity(ctx, 'sua', 'payment', payment_id, pid,
                     f'Sửa khoản thu phòng {room_label(pay["room_id"])}: {money(data["amount"])}{change}')
    return {'ok': True}


@route('DELETE', r'/api/payments/(\d+)', owner_only=True)
def api_payment_delete(ctx, payment_id):
    payment_id = int(payment_id)
    pay = get_or_404('payments', payment_id, 'khoản thu')
    pid = room_property_id(pay['room_id'])
    ctx.allow(pid)
    with db().transaction():
        db().x('DELETE FROM payments WHERE id = ?', (payment_id,))
        log_activity(ctx, 'xoa', 'payment', payment_id, pid,
                     f'Xoá khoản thu {money(pay["amount"])} phòng {room_label(pay["room_id"])} ngày '
                     f'{datetime.date.fromisoformat(pay["date"]).strftime("%d/%m/%Y")}')
    return {'ok': True}


# ---------------------------------------------------------------------------
# API: thu chi
# ---------------------------------------------------------------------------
def parse_transaction(b):
    kind = text(b.get('type'), 5)
    if kind not in ('thu', 'chi'):
        raise ApiError(400, 'Vui lòng chọn loại Thu hoặc Chi.')
    room_id = integer(b.get('room_id'), 'phòng')
    if room_id:
        property_id = room_property_id(room_id)
        if property_id is None:
            raise ApiError(400, 'Phòng không tồn tại.')
    else:
        property_id = integer(b.get('property_id'), 'nhà')   # để trống = khoản chung của các nhà
        if property_id and not db().q1('SELECT id FROM properties WHERE id = ?', (property_id,)):
            raise ApiError(400, 'Nhà không tồn tại.')
    content = text(b.get('content'), 300)
    if not content:
        raise ApiError(400, 'Vui lòng nhập nội dung.')
    return {
        'date': date_str(b.get('date'), 'ngày', required=True),
        'type': kind,
        'property_id': property_id or None,
        'room_id': room_id or None,
        'category': text(b.get('category'), 50) or 'Khác',
        'content': content,
        'amount': integer(b.get('amount'), 'số tiền', required=True, minimum=1),
        'note': text(b.get('note'), 500),
    }


def tx_summary(verb, data):
    kind = 'thu' if data['type'] == 'thu' else 'chi'
    where = f' phòng {room_label(data["room_id"])}' if data.get('room_id') else ''
    return f'{verb} khoản {kind} {money(data["amount"])}: {data["content"]}{where}'


@route('POST', '/api/transactions')
def api_tx_create(ctx):
    data = parse_transaction(ctx.json())
    ctx.allow(data['property_id'])
    with db().transaction():
        new_id = insert('transactions', {**data, 'created_by': ctx.user_id})
        log_activity(ctx, 'them', 'transaction', new_id, data['property_id'], tx_summary('Ghi', data))
    return {'id': new_id}


@route('PUT', r'/api/transactions/(\d+)')
def api_tx_update(ctx, tx_id):
    tx_id = int(tx_id)
    old = get_or_404('transactions', tx_id, 'khoản thu chi')
    ctx.allow(old['property_id'])
    ctx.own_or_owner(old['created_by'], 'khoản thu chi')
    data = parse_transaction(ctx.json())
    ctx.allow(data['property_id'])
    with db().transaction():
        update('transactions', tx_id, data)
        log_activity(ctx, 'sua', 'transaction', tx_id, data['property_id'], tx_summary('Sửa', data))
    return {'ok': True}


@route('DELETE', r'/api/transactions/(\d+)', owner_only=True)
def api_tx_delete(ctx, tx_id):
    tx_id = int(tx_id)
    old = get_or_404('transactions', tx_id, 'khoản thu chi')
    ctx.allow(old['property_id'])
    with db().transaction():
        db().x('DELETE FROM transactions WHERE id = ?', (tx_id,))
        log_activity(ctx, 'xoa', 'transaction', tx_id, old['property_id'], tx_summary('Xoá', old))
    return {'ok': True}


# ---------------------------------------------------------------------------
# API: cài đặt
# ---------------------------------------------------------------------------
def slugify(value):
    import unicodedata
    value = unicodedata.normalize('NFD', value.lower()).replace('đ', 'd')
    value = ''.join(c for c in value if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9]+', '-', value).strip('-')[:30] or 'dv'


def parse_property_settings(b):
    """Đọc các nhóm cài đặt riêng của một nhà có trong `b` (đơn giá, phí, ngân hàng, hoá đơn)."""
    updates = {}
    if isinstance(b.get('prices'), dict):
        p = b['prices']
        updates['prices'] = {
            'electricity': integer(p.get('electricity'), 'đơn giá điện', minimum=0, default=0),
            'water': integer(p.get('water'), 'đơn giá nước', minimum=0, default=0),
        }
    if isinstance(b.get('services'), list):
        services, used = [], set()
        for s in b['services'][:30]:
            if not isinstance(s, dict):
                continue
            name = text(s.get('name'), 50)
            if not name:
                continue
            sid = text(s.get('id'), 40) or slugify(name)
            base, n = sid, 2
            while sid in used:
                sid, n = f'{base}-{n}', n + 1
            used.add(sid)
            services.append({
                'id': sid, 'name': name,
                'price': integer(s.get('price'), f'đơn giá "{name}"', minimum=0, default=0),
                'per': 'person' if s.get('per') == 'person' else 'room',
            })
        updates['services'] = services
    if isinstance(b.get('bank'), dict):
        p = b['bank']
        updates['bank'] = {
            'bin': re.sub(r'\D', '', text(p.get('bin'), 10)),
            'bank_name': text(p.get('bank_name'), 100),
            'account': re.sub(r'\s', '', text(p.get('account'), 40)),
            'holder': text(p.get('holder'), 100),
        }
    if isinstance(b.get('invoice'), dict):
        p = b['invoice']
        rounding = text(p.get('rounding'), 20)
        updates['invoice'] = {
            'rounding': rounding if rounding in ROUNDING_MODES else 'none',
            'footer': text(p.get('footer'), 500),
            'show_qr': bool(p.get('show_qr')),
            'transfer_note': text(p.get('transfer_note'), 60) or DEFAULT_TRANSFER_NOTE,
        }
    return updates


PROPERTY_CODE_RE = re.compile(r'^[A-Z0-9]{1,6}$')


def parse_property_info(b, property_id=None):
    name = text(b.get('name'), 100)
    if not name:
        raise ApiError(400, 'Vui lòng nhập tên nhà.')
    others = {r['code'].upper() for r in db().q('SELECT code FROM properties WHERE id != ?', (property_id or 0,))}
    code = re.sub(r'[^A-Za-z0-9]', '', ascii_fold(text(b.get('code'), 20))).upper()
    if not code:
        code = code_from_name(name, others)
    if not PROPERTY_CODE_RE.match(code):
        raise ApiError(400, 'Mã nhà gồm 1 đến 6 chữ cái không dấu hoặc chữ số, VD: VP.')
    if code in others:
        raise ApiError(409, f'Mã nhà "{code}" đã được dùng cho nhà khác.')
    return {
        'name': name, 'code': code,
        'address': text(b.get('address'), 200),
        'phone': text(b.get('phone'), 30),
        'owner': text(b.get('owner'), 100),
        'note': text(b.get('note'), 500),
    }


def new_property_settings(copy_from=None):
    """Cài đặt cho nhà mới: chép từ nhà mẫu (mặc định là nhà đầu tiên); copy_from=0 là để trống."""
    if copy_from == 0:
        return merge_property_settings({})
    src = db().get_property(copy_from) if copy_from else None
    if not src:
        first = db().q1('SELECT id FROM properties ORDER BY active DESC, sort, id LIMIT 1')
        src = db().get_property(first['id']) if first else None
    settings = {k: src['settings'][k] for k in PROPERTY_SETTING_KEYS} if src else {}
    inv = settings.get('invoice')
    if inv and '{nha}' not in (inv.get('transfer_note') or ''):
        settings['invoice'] = {**inv, 'transfer_note': DEFAULT_TRANSFER_NOTE}
    return settings


def next_property_sort():
    return db().q1('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM properties')['n']


@route('POST', '/api/properties', owner_only=True)
def api_property_create(ctx):
    b = ctx.json()
    info = parse_property_info(b)
    settings = new_property_settings(integer(b.get('copy_from'), 'nhà mẫu'))
    settings.update(parse_property_settings(b))
    with db().transaction():
        new_id = insert('properties', {**info, 'settings': json.dumps(settings, ensure_ascii=False),
                                       'sort': next_property_sort()})
        log_activity(ctx, 'them', 'property', new_id, new_id, f'Thêm nhà {info["name"]} (mã {info["code"]})')
    return {'id': new_id, 'code': info['code']}


@route('PUT', r'/api/properties/(\d+)', owner_only=True)
def api_property_update(ctx, property_id):
    property_id = int(property_id)
    prop = get_or_404('properties', property_id, 'nhà')
    ctx.allow(property_id)
    b = ctx.json()
    data = {}
    if 'name' in b:
        data.update(parse_property_info(b, property_id))
    if 'active' in b:
        active = bool(b.get('active'))
        if not active:
            others = db().q1('SELECT COUNT(*) AS n FROM properties WHERE active = 1 AND id != ?', (property_id,))
            if not others['n']:
                raise ApiError(400, 'Cần ít nhất một nhà đang dùng.')
            living = db().q1("SELECT COUNT(*) AS n FROM tenants t JOIN rooms r ON r.id = t.room_id "
                             "WHERE r.property_id = ? AND t.status = 'active'", (property_id,))['n']
            if living:
                raise ApiError(400, f'Nhà này còn {living} người đang thuê. '
                                    'Hãy trả phòng cho họ trước khi ngừng dùng nhà.')
        data['active'] = 1 if active else 0
    if 'sort' in b:
        data['sort'] = integer(b.get('sort'), 'thứ tự', default=0)
    settings = parse_property_settings(b)
    with db().transaction():
        if data:
            update('properties', property_id, data)
        if settings:
            db().set_property_settings(property_id, settings)
        name = data.get('name') or prop['name']
        if 'active' in data and data['active'] != prop['active']:
            log_activity(ctx, 'sua', 'property', property_id, property_id,
                         f'{"Dùng lại" if data["active"] else "Ngừng dùng"} nhà {name}')
        if set(data) - {'active', 'sort'} or settings:
            groups = {'prices': 'đơn giá', 'services': 'phí dịch vụ', 'bank': 'tài khoản nhận tiền',
                      'invoice': 'mẫu hoá đơn'}
            parts = (['thông tin nhà'] if set(data) - {'active', 'sort'} else []) + \
                [groups[k] for k in settings if k in groups]
            log_activity(ctx, 'sua', 'property', property_id, property_id,
                         f'Sửa {", ".join(parts)} của nhà {name}')
    return {'ok': True}


@route('DELETE', r'/api/properties/(\d+)', owner_only=True)
def api_property_delete(ctx, property_id):
    property_id = int(property_id)
    p = get_or_404('properties', property_id, 'nhà')
    ctx.allow(property_id)
    if db().q1('SELECT id FROM rooms WHERE property_id = ? LIMIT 1', (property_id,)) or \
            db().q1('SELECT id FROM transactions WHERE property_id = ? LIMIT 1', (property_id,)):
        raise ApiError(409, f'Nhà {p["name"]} đã có phòng hoặc khoản thu chi nên không xoá được. '
                            'Bạn có thể chọn "Ngừng dùng" để ẩn nhà này.')
    others = db().q1('SELECT COUNT(*) AS n FROM properties WHERE active = 1 AND id != ?', (property_id,))
    if not others['n']:
        raise ApiError(400, 'Cần ít nhất một nhà đang dùng.')
    with db().transaction():
        db().x('DELETE FROM properties WHERE id = ?', (property_id,))
        log_activity(ctx, 'xoa', 'property', property_id, None, f'Xoá nhà {p["name"]}')
    # Bỏ nhà đã xoá khỏi danh sách nhà được giao của người quản lý.
    for u in db().users():
        if property_id in u['property_ids']:
            with db().transaction():
                db().x('UPDATE users SET property_ids = ? WHERE id = ?',
                       (json.dumps([i for i in u['property_ids'] if i != property_id]), u['id']))
    return {'ok': True}


@route('PUT', '/api/settings', owner_only=True)
def api_settings_update(ctx):
    """Cài đặt dùng chung cho mọi nhà. Cài đặt riêng của nhà sửa qua /api/properties/:id."""
    b = ctx.json()
    updates = {}
    if isinstance(b.get('categories'), list):
        cats = []
        for c in b['categories'][:40]:
            c = text(c, 50)
            if c and c not in cats:
                cats.append(c)
        updates['categories'] = cats or ['Khác']
    if isinstance(b.get('alerts'), dict):
        days = integer(b['alerts'].get('contract_days'), 'số ngày báo trước', minimum=1, default=30)
        updates['alerts'] = {'contract_days': min(days, 365)}
    with db().transaction():
        for key, value in updates.items():
            db().set_setting(key, value)
        if updates:
            names = {'categories': 'hạng mục thu chi', 'alerts': 'nhắc hạn hợp đồng'}
            log_activity(ctx, 'sua', 'settings', summary='Sửa ' + ', '.join(names[k] for k in updates))
    return {'ok': True}


@route('PUT', '/api/remote', local_only=True)
def api_remote_update(ctx):
    b = ctx.json()
    enabled = bool(b.get('enabled'))
    remote = dict(db().get_settings()['remote'])
    pin = str(b.get('pin') or '').strip()
    if APP.server_mode:
        enabled = True   # chế độ máy chủ: luôn cho đăng nhập từ xa
    was_enabled = bool(remote.get('enabled'))
    with db().transaction():
        if pin:
            if not re.fullmatch(r'\d{4,8}', pin):
                raise ApiError(400, 'Mã PIN phải gồm 4 đến 8 chữ số.')
            remote['pin_salt'] = secrets.token_hex(16)
            remote['pin_hash'] = hash_pin(pin, remote['pin_salt'])
            # Đăng xuất các máy dùng mã PIN cũ, trừ máy đang đổi mã (chế độ máy chủ).
            token = ctx.handler.session_token() or ''
            db().x('DELETE FROM sessions WHERE user_id IS NULL AND token_hash != ?',
                   (hashlib.sha256(token.encode()).hexdigest(),))
            log_activity(ctx, 'sua', 'settings', summary='Đổi mã PIN của chủ nhà')
        if enabled and not remote.get('pin_hash'):
            raise ApiError(400, 'Vui lòng đặt mã PIN trước khi bật truy cập từ điện thoại.')
        if not enabled:
            db().x('DELETE FROM sessions')
        if enabled != was_enabled:
            log_activity(ctx, 'sua', 'settings',
                         summary='Bật mở app từ điện thoại' if enabled else 'Tắt mở app từ điện thoại')
        remote['enabled'] = enabled
        db().set_setting('remote', remote)
    if APP.server_mode:
        # Máy chủ: luôn nhận kết nối, việc giữ máy không ngủ do người quản trị máy chủ lo.
        return {'ok': True, 'restart_required': False}
    if enabled:
        APP.keep_awake.start()
    else:
        APP.keep_awake.stop()
    listening_lan = APP.bound_host != '127.0.0.1'
    return {'ok': True, 'restart_required': enabled != listening_lan}


# ---------------------------------------------------------------------------
# API: dữ liệu (xuất / sao lưu / khôi phục / nhập Excel)
# ---------------------------------------------------------------------------
def filter_state(state, property_ids):
    """Chỉ giữ dữ liệu của các nhà trong `property_ids`."""
    rooms = [r for r in state['rooms'] if r['property_id'] in property_ids]
    room_ids = {r['id'] for r in rooms}
    out = dict(state)
    out['rooms'] = rooms
    out['tenants'] = [t for t in state['tenants'] if t['room_id'] in room_ids]
    out['invoices'] = [i for i in state['invoices'] if i['room_id'] in room_ids]
    out['payments'] = [p for p in state['payments'] if p['room_id'] in room_ids]
    out['transactions'] = [t for t in state['transactions']
                           if t['property_id'] in property_ids or t['room_id'] in room_ids]
    if 'properties' in state:
        out['properties'] = [p for p in state['properties'] if p['id'] in property_ids]
    if 'readings' in state:
        out['readings'] = [x for x in state['readings'] if x['room_id'] in room_ids]
    return out


@route('GET', r'/api/export\.xlsx', owner_only=True)
def api_export(ctx):
    state = compute_state(db())
    state['settings'] = db().get_settings()
    state['properties'] = db().properties()
    property_id = integer(ctx.arg('property_id'), 'nhà')
    suffix = ''
    if property_id:
        p = get_or_404('properties', property_id, 'nhà')
        ctx.allow(property_id)
        state = filter_state(state, {property_id})
        suffix = '-' + p['code'].lower()
    data = xlsx_export.build_workbook(state)
    name = f'nha-tro{suffix}-{datetime.date.today().strftime("%Y%m%d")}.xlsx'
    return Response(200, data, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename=name)


@route('GET', r'/api/backup\.db', owner_only=True)
def api_backup(ctx):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'backup.db'
        db().backup_to(path)
        data = path.read_bytes()
    name = f'nhatro-saoluu-{datetime.datetime.now().strftime("%Y%m%d-%H%M")}.db'
    return Response(200, data, 'application/vnd.sqlite3', filename=name)


@route('POST', '/api/backup-now', local_only=True)
def api_backup_now(ctx):
    path = make_backup('thu-cong')
    return {'ok': True, 'file': path.name}


@route('POST', '/api/restore', local_only=True)
def api_restore(ctx):
    raw = ctx.raw(max_size=300 * 1024 * 1024)
    if not raw.startswith(b'SQLite format 3\x00'):
        raise ApiError(400, 'File không phải bản sao lưu của app (.db).')
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'restore.db'
        path.write_bytes(raw)
        if not validate_backup_file(path):
            raise ApiError(400, 'File sao lưu không hợp lệ hoặc không phải của App Quản Lý Nhà Trọ.')
        if backup_schema_version(path) > SCHEMA_VERSION:
            raise ApiError(400, 'Bản sao lưu này được tạo từ phiên bản app mới hơn. '
                                'Hãy cập nhật app trước khi khôi phục.')
        make_backup('truoc-khoi-phuc')
        # Tài khoản, mã PIN, phiên đăng nhập và nhật ký là của máy này, không thuộc dữ liệu nhà trọ:
        # giữ nguyên bản hiện tại để khôi phục không làm sống lại tài khoản đã khoá hay mã PIN cũ,
        # và không xoá dấu vết những việc đã làm sau lúc sao lưu.
        keep = {
            'remote': db().get_settings()['remote'],
            'users': db().q('SELECT * FROM users'),
            'sessions': db().q('SELECT * FROM sessions'),
            'activity': db().q('SELECT * FROM activity ORDER BY id'),
        }
        db().restore_from(path)
        keep_access(keep)
    with db().transaction():
        log_activity(ctx, 'khoi-phuc', 'data',
                     summary='Khôi phục dữ liệu từ file sao lưu. Những gì ghi sau lúc sao lưu không còn trong dữ liệu')
    return {'ok': True}


def keep_access(keep):
    """Sau khi khôi phục: đặt lại tài khoản, mã PIN, phiên đăng nhập như trước khi khôi phục."""
    with db().transaction():
        db().set_setting('remote', keep['remote'])
        current = [u['id'] for u in keep['users']]
        marks = ','.join('?' for _ in current) or 'NULL'
        # Tài khoản chỉ có trong bản sao lưu (đã bị xoá sau đó): khoá lại, đổi tên đăng nhập cho khỏi trùng.
        db().x(f"UPDATE users SET active = 0, username = username || '-cu-' || id WHERE id NOT IN ({marks})", current)
        # Đổi tạm tên đăng nhập của các tài khoản hiện có để khỏi trùng khi ghi lại (tên có thể đã đổi qua lại).
        db().x(f"UPDATE users SET username = '~' || id WHERE id IN ({marks})", current)
        for u in keep['users']:
            cols = [c for c in u if c != 'id']
            if db().q1('SELECT id FROM users WHERE id = ?', (u['id'],)):
                db().x(f'UPDATE users SET {", ".join(c + " = ?" for c in cols)} WHERE id = ?',
                       [u[c] for c in cols] + [u['id']])
            else:
                db().x(f'INSERT INTO users(id, {", ".join(cols)}) VALUES(?, {", ".join("?" for _ in cols)})',
                       [u['id']] + [u[c] for c in cols])
        # Bỏ các nhà không còn trong dữ liệu đã khôi phục khỏi danh sách nhà được giao.
        known = {r['id'] for r in db().q('SELECT id FROM properties')}
        for u in db().users():
            ids = [i for i in u['property_ids'] if i in known]
            if ids != u['property_ids']:
                db().x('UPDATE users SET property_ids = ? WHERE id = ?', (json.dumps(ids), u['id']))
        db().x('DELETE FROM sessions')
        for row in keep['sessions']:
            cols = list(row)
            db().x(f'INSERT INTO sessions({", ".join(cols)}) VALUES({", ".join("?" for _ in cols)})',
                   [row[c] for c in cols])
        # Nhật ký: gộp nhật ký hiện tại vào nhật ký trong bản sao lưu (thường là các việc làm sau lúc
        # sao lưu), bỏ các dòng hai bên đều có, rồi xếp lại theo thời gian.
        restored = db().q('SELECT * FROM activity ORDER BY id')
        have = collections.Counter(activity_key(r) for r in restored)
        extra = []
        for row in keep['activity']:
            k = activity_key(row)
            if have[k]:
                have[k] -= 1
            else:
                extra.append(row)
        if extra:
            db().x('DELETE FROM activity')
            for row in sorted(restored + extra, key=lambda r: r['at']):
                db().x(f'INSERT INTO activity({", ".join(ACTIVITY_COLUMNS)}) '
                       f'VALUES({", ".join("?" for _ in ACTIVITY_COLUMNS)})',
                       [row[c] for c in ACTIVITY_COLUMNS])


ACTIVITY_COLUMNS = ('at', 'user_id', 'actor', 'action', 'entity', 'entity_id', 'property_id', 'summary', 'ip')


def activity_key(row):
    return tuple(row[c] for c in ACTIVITY_COLUMNS)


@route('POST', '/api/import-excel', local_only=True)
def api_import_excel(ctx):
    raw = ctx.raw(max_size=60 * 1024 * 1024)
    if not raw.startswith(b'PK'):
        raise ApiError(400, 'File không phải định dạng Excel .xlsx.')
    new = ctx.arg('new') == '1'
    property_id = integer(ctx.arg('property_id'), 'nhà')
    if not new:
        if not property_id:
            active = db().q('SELECT id FROM properties WHERE active = 1')
            if len(active) != 1:
                raise ApiError(400, 'Vui lòng chọn nhà để nhập dữ liệu.')
            property_id = active[0]['id']
        get_or_404('properties', property_id, 'nhà')
    if db().q1('SELECT id FROM rooms LIMIT 1'):
        make_backup('truoc-nhap-excel')
    created = None
    if new:
        count = db().q1('SELECT COUNT(*) AS n FROM properties')['n']
        info = parse_property_info({'name': text(ctx.arg('name'), 100) or f'Nhà {count + 1}',
                                    'code': text(ctx.arg('code'), 10)})
        with db().transaction():
            created = insert('properties', {**info, 'sort': next_property_sort(),
                                            'settings': json.dumps(new_property_settings(), ensure_ascii=False)})
        property_id = created
    try:
        report = xlsx_import.import_workbook(db(), raw, property_id)
    except xlsx_import.ImportError_ as e:
        if created:
            with db().transaction():
                db().x('DELETE FROM properties WHERE id = ?', (created,))
        raise ApiError(400, str(e)) from None
    p = db().get_property(property_id)
    with db().transaction():
        log_activity(ctx, 'nhap-excel', 'data', None, property_id,
                     f'Nhập dữ liệu từ file Excel vào nhà {p["name"] if p else ""}'
                     f'{" (nhà mới)" if created else ""}')
    return report


@route('POST', '/api/dismiss-import-report', owner_only=True)
def api_dismiss_import_report(ctx):
    with db().transaction():
        db().set_meta('import_report', 'null')
    return {'ok': True}


@route('POST', '/api/dismiss-notice', owner_only=True)
def api_dismiss_notice(ctx):
    key = text(ctx.json().get('key'), 40)
    if key not in ('import_report', 'upgrade_notice'):
        raise ApiError(400, 'Thông báo không hợp lệ.')
    with db().transaction():
        db().set_meta(key, 'null')
    return {'ok': True}


# ---------------------------------------------------------------------------
# API: người quản lý (tài khoản), nhật ký, nộp tiền
# ---------------------------------------------------------------------------
USERNAME_RE = re.compile(r'^[a-z0-9._-]{3,30}$')


def check_password(password):
    if len(password) < 6:
        raise ApiError(400, 'Mật khẩu phải có ít nhất 6 ký tự.')
    if len(password) > 100:
        raise ApiError(400, 'Mật khẩu quá dài.')


def parse_user(b, user_id=None):
    name = text(b.get('name'), 100)
    if not name:
        raise ApiError(400, 'Vui lòng nhập tên người quản lý.')
    username = (text(b.get('username'), 30) or '').lower()
    if not USERNAME_RE.match(username):
        raise ApiError(400, 'Tên đăng nhập gồm 3 đến 30 ký tự: chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.')
    taken = db().q1('SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?', (username, user_id or 0))
    if taken:
        raise ApiError(409, f'Tên đăng nhập "{username}" đã có người dùng.')
    ids = b.get('property_ids')
    if not isinstance(ids, list):
        ids = []
    known = {r['id'] for r in db().q('SELECT id FROM properties')}
    property_ids = sorted({int(i) for i in ids if str(i).isdigit() and int(i) in known})
    if not property_ids:
        raise ApiError(400, 'Vui lòng chọn ít nhất một nhà giao cho người này quản lý.')
    return {
        'name': name,
        'username': username,
        'phone': text(b.get('phone'), 30),
        'property_ids': json.dumps(property_ids),
    }


def user_history(user_id):
    for table, col in (('payments', 'created_by'), ('invoices', 'created_by'),
                       ('transactions', 'created_by'), ('handovers', 'user_id')):
        if db().q1(f'SELECT id FROM {table} WHERE {col} = ? LIMIT 1', (user_id,)):
            return True
    return False


@route('POST', '/api/users', owner_only=True)
def api_user_create(ctx):
    b = ctx.json()
    data = parse_user(b)
    password = str(b.get('password') or '')
    check_password(password)
    salt = secrets.token_hex(16)
    with db().transaction():
        new_id = insert('users', {**data, 'pass_salt': salt, 'pass_hash': hash_pin(password, salt), 'role': 'manager'})
        log_activity(ctx, 'them', 'user', new_id, summary=f'Thêm người quản lý {data["name"]} ({data["username"]})')
    return {'id': new_id}


@route('PUT', r'/api/users/(\d+)', owner_only=True)
def api_user_update(ctx, user_id):
    user_id = int(user_id)
    old = db().get_user(user_id)
    if not old:
        raise ApiError(404, 'Không tìm thấy người quản lý.')
    b = ctx.json()
    data = {}
    notes = []
    if 'name' in b:
        data.update(parse_user(b, user_id))
        notes.append('thông tin')
    if 'active' in b:
        data['active'] = 1 if b.get('active') else 0
    password = str(b.get('password') or '')
    if password:
        check_password(password)
        data['pass_salt'] = secrets.token_hex(16)
        data['pass_hash'] = hash_pin(password, data['pass_salt'])
        notes.append('mật khẩu')
    if not data:
        return {'ok': True}
    with db().transaction():
        update('users', user_id, data)
        if password or data.get('active') == 0:
            db().x('DELETE FROM sessions WHERE user_id = ?', (user_id,))   # đăng xuất khỏi mọi máy
        name = data.get('name') or old['name']
        if 'active' in data and bool(data['active']) != old['active']:
            log_activity(ctx, 'sua', 'user', user_id,
                         summary=f'{"Mở lại" if data["active"] else "Khoá"} tài khoản của {name}')
        if notes:
            log_activity(ctx, 'sua', 'user', user_id, summary=f'Sửa {" và ".join(notes)} của {name}')
    return {'ok': True}


@route('DELETE', r'/api/users/(\d+)', owner_only=True)
def api_user_delete(ctx, user_id):
    user_id = int(user_id)
    u = db().get_user(user_id)
    if not u:
        raise ApiError(404, 'Không tìm thấy người quản lý.')
    if user_history(user_id):
        raise ApiError(409, f'{u["name"]} đã thu tiền hoặc ghi sổ nên không xoá được. '
                            'Hãy khoá tài khoản để người này không đăng nhập được nữa.')
    with db().transaction():
        db().x('DELETE FROM sessions WHERE user_id = ?', (user_id,))
        db().x('DELETE FROM users WHERE id = ?', (user_id,))
        log_activity(ctx, 'xoa', 'user', user_id, summary=f'Xoá người quản lý {u["name"]}')
    return {'ok': True}


@route('PUT', '/api/me/password')
def api_my_password(ctx):
    """Người quản lý tự đổi mật khẩu của mình."""
    if not ctx.user:
        raise ApiError(400, 'Chủ nhà đổi mã PIN trong mục "Mở app trên điện thoại".')
    b = ctx.json()
    user = db().get_user(ctx.user_id, private=True)
    current = str(b.get('current') or '')
    if not hmac.compare_digest(hash_pin(current, user['pass_salt']), user['pass_hash']):
        raise ApiError(400, 'Mật khẩu hiện tại không đúng.')
    password = str(b.get('password') or '')
    check_password(password)
    salt = secrets.token_hex(16)
    token = ctx.handler.session_token()
    with db().transaction():
        update('users', ctx.user_id, {'pass_salt': salt, 'pass_hash': hash_pin(password, salt)})
        # đăng xuất các máy khác, giữ máy đang dùng
        db().x('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?',
               (ctx.user_id, hashlib.sha256((token or '').encode()).hexdigest()))
        log_activity(ctx, 'sua', 'user', ctx.user_id, summary=f'{ctx.actor} đổi mật khẩu')
    return {'ok': True}


@route('GET', '/api/activity', owner_only=True)
def api_activity(ctx):
    limit = min(integer(ctx.arg('limit'), 'số dòng', minimum=1, default=200), 1000)
    before = integer(ctx.arg('before'), 'mốc')
    where, params = [], []
    if before:
        where.append('id < ?')
        params.append(before)
    user = ctx.arg('user')
    if user == 'owner':
        where.append('user_id IS NULL')
    elif user and user.isdigit():
        where.append('user_id = ?')
        params.append(int(user))
    prop = integer(ctx.arg('property_id'), 'nhà')
    if prop:
        where.append('property_id = ?')
        params.append(prop)
    sql = 'SELECT * FROM activity' + (' WHERE ' + ' AND '.join(where) if where else '') + ' ORDER BY id DESC LIMIT ?'
    rows = db().q(sql, (*params, limit + 1))
    return {'items': rows[:limit], 'more': len(rows) > limit}


def cash_summary(user_ids=None):
    """Tiền mặt mỗi người quản lý đang giữ = tiền mặt thu của khách + khoản thu khác họ ghi
    − khoản chi họ ghi − tiền đã nộp chủ (đã được chủ xác nhận)."""
    users = db().users()
    if user_ids is not None:
        users = [u for u in users if u['id'] in user_ids]
    out = []
    for u in users:
        uid = u['id']
        collected = db().q1("SELECT COALESCE(SUM(amount), 0) AS s FROM payments "
                            "WHERE created_by = ? AND method = 'Tiền mặt'", (uid,))['s']
        other = db().q1("SELECT COALESCE(SUM(amount), 0) AS s FROM transactions "
                        "WHERE created_by = ? AND type = 'thu'", (uid,))['s']
        spent = db().q1("SELECT COALESCE(SUM(amount), 0) AS s FROM transactions "
                        "WHERE created_by = ? AND type = 'chi'", (uid,))['s']
        handed = db().q1("SELECT COALESCE(SUM(amount), 0) AS s FROM handovers "
                         "WHERE user_id = ? AND status = 'confirmed'", (uid,))['s']
        pending = db().q1("SELECT COALESCE(SUM(amount), 0) AS s FROM handovers "
                          "WHERE user_id = ? AND status = 'pending'", (uid,))['s']
        out.append({'user_id': uid, 'collected': collected, 'other': other, 'spent': spent, 'handed': handed,
                    'pending': pending, 'holding': collected + other - spent - handed})
    return out


@route('POST', '/api/handovers')
def api_handover_create(ctx):
    """Người quản lý báo đã nộp tiền cho chủ (chờ chủ xác nhận). Chủ nhà ghi thay thì coi như đã nhận."""
    b = ctx.json()
    if ctx.user:
        user_id = ctx.user_id
    else:
        user_id = integer(b.get('user_id'), 'người quản lý', required=True)
        if not db().get_user(user_id):
            raise ApiError(400, 'Người quản lý không tồn tại.')
    amount = integer(b.get('amount'), 'số tiền', required=True, minimum=1)
    date = date_str(b.get('date'), 'ngày nộp', required=True)
    note = text(b.get('note'), 300)
    status = 'pending' if ctx.user else 'confirmed'
    name = db().get_user(user_id)['name']
    with db().transaction():
        new_id = insert('handovers', {'user_id': user_id, 'amount': amount, 'date': date, 'note': note,
                                      'status': status,
                                      'confirmed_at': None if ctx.user else datetime.datetime.now().isoformat(timespec='minutes')})
        log_activity(ctx, 'nop-tien', 'handover', new_id, summary=(
            f'{name} báo đã nộp {money(amount)} cho chủ nhà' if ctx.user
            else f'Chủ nhà ghi đã nhận {money(amount)} từ {name}'))
    return {'id': new_id}


@route('POST', r'/api/handovers/(\d+)/confirm', owner_only=True)
def api_handover_confirm(ctx, handover_id):
    h = get_or_404('handovers', int(handover_id), 'lần nộp tiền')
    if h['status'] == 'confirmed':
        return {'ok': True}
    name = (db().get_user(h['user_id']) or {}).get('name', '')
    with db().transaction():
        db().x("UPDATE handovers SET status = 'confirmed', confirmed_at = ? WHERE id = ?",
               (datetime.datetime.now().isoformat(timespec='minutes'), h['id']))
        log_activity(ctx, 'nop-tien', 'handover', h['id'],
                     summary=f'Chủ nhà xác nhận đã nhận {money(h["amount"])} từ {name}')
    return {'ok': True}


@route('DELETE', r'/api/handovers/(\d+)')
def api_handover_delete(ctx, handover_id):
    h = get_or_404('handovers', int(handover_id), 'lần nộp tiền')
    if not ctx.is_owner and (h['user_id'] != ctx.user_id or h['status'] != 'pending'):
        raise ApiError(403, 'Bạn chỉ huỷ được lần nộp tiền chủ nhà chưa xác nhận.')
    name = (db().get_user(h['user_id']) or {}).get('name', '')
    with db().transaction():
        db().x('DELETE FROM handovers WHERE id = ?', (h['id'],))
        log_activity(ctx, 'xoa', 'handover', h['id'], summary=f'Huỷ lần nộp {money(h["amount"])} của {name}')
    return {'ok': True}


# ---------------------------------------------------------------------------
# Khởi động
# ---------------------------------------------------------------------------
class Server(ThreadingHTTPServer):
    daemon_threads = True

    def server_bind(self):
        # Bỏ qua socket.getfqdn() (có thể rất chậm trên macOS).
        socketserver.TCPServer.server_bind(self)
        self.server_name = 'localhost'
        self.server_port = self.server_address[1]


def db_fingerprint(path):
    return hashlib.sha256(str(Path(path).resolve()).encode()).hexdigest()[:16]


def running_app(port, db_path):
    """Phiên bản của app đang chạy ở cổng `port` VÀ dùng cùng file dữ liệu `db_path`; None nếu không có.
    Bản cũ (trước 2.0.1) không cho biết file dữ liệu: coi là cùng dữ liệu khi đang dùng file mặc định."""
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/ping', timeout=1.5) as resp:
            info = json.loads(resp.read().decode())
    except Exception:
        return None
    if not isinstance(info, dict) or info.get('app') != 'nhatro':
        return None
    if info.get('db'):
        same = info['db'] == db_fingerprint(db_path)
    else:
        same = Path(db_path).resolve() == (DATA_DIR / 'nhatro.db').resolve()
    return str(info.get('version') or '0') if same else None


def port_free(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.5)
        return s.connect_ex(('127.0.0.1', port)) != 0


def stop_running_app(port):
    """Yêu cầu bản app đang chạy ở cổng `port` tự tắt (bản 2.0.1 trở đi có lệnh này).
    Trả về True khi cổng đã trống."""
    req = urllib.request.Request(f'http://127.0.0.1:{port}/api/shutdown', data=b'{}', method='POST',
                                 headers={'X-App': 'nhatro', 'Content-Type': 'application/json'})
    try:
        urllib.request.urlopen(req, timeout=3).close()
    except Exception:
        return False
    end = time.time() + 10
    while time.time() < end:
        if port_free(port):
            return True
        time.sleep(0.2)
    return False


def open_browser(url):
    threading.Timer(0.5, lambda: webbrowser.open(url)).start()


def main():
    parser = argparse.ArgumentParser(description='App Quản Lý Nhà Trọ')
    parser.add_argument('--port', type=int, default=int(os.environ.get('NHATRO_PORT', DEFAULT_PORT)))
    parser.add_argument('--no-browser', action='store_true', help='không tự mở trình duyệt')
    parser.add_argument('--db', default=str(DATA_DIR / 'nhatro.db'), help='đường dẫn file dữ liệu')
    parser.add_argument('--import-excel', metavar='FILE', help='nhập dữ liệu từ file Excel rồi thoát')
    parser.add_argument('--allow-host', action='append', default=[], metavar='TEN_MIEN',
                        help='cho phép mở app qua tên miền này (VD khi đặt sau một máy chủ chuyển tiếp)')
    parser.add_argument('--server', action='store_true',
                        help='chế độ máy chủ: không tin máy chạy app, ai cũng phải đăng nhập (chủ nhà dùng mã PIN)')
    parser.add_argument('--host', help='địa chỉ lắng nghe (mặc định 0.0.0.0 ở chế độ máy chủ)')
    parser.add_argument('--set-pin', metavar='PIN', help='đặt mã PIN của chủ nhà (4 đến 8 chữ số) rồi thoát')
    args = parser.parse_args()
    APP.server_mode = args.server or os.environ.get('NHATRO_SERVER') == '1'
    APP.allowed_hosts = {h.strip().lower() for h in args.allow_host + os.environ.get('NHATRO_HOSTS', '').split(',')
                         if h.strip()}
    starting = args.set_pin is None and not args.import_excel
    APP.db_id = db_fingerprint(args.db)

    # Kiểm tra app đang chạy TRƯỚC khi mở dữ liệu: không được nâng cấp dữ liệu khi một bản khác còn đang dùng nó.
    url = f'http://localhost:{args.port}'
    running = running_app(args.port, args.db)
    if running is not None and running != APP_VERSION:
        if not (starting and stop_running_app(args.port)):
            print(f'Bản app cũ (phiên bản {running}) vẫn đang chạy tại {url}.')
            print('Hãy đóng cửa sổ Terminal đang chạy bản đó (bấm "Kết thúc" nếu máy hỏi),')
            print('rồi bấm đúp lại file "Mở App Quản Lý Nhà Trọ.command" để mở bản mới.')
            if starting and not args.no_browser:
                webbrowser.open(url)
            sys.exit(3)
        print(f'Đã tắt bản app cũ (phiên bản {running}) để mở bản mới.')
        running = None
    if running is not None and starting:
        print(f'App đã đang chạy tại {url} — đang mở trình duyệt...')
        if not args.no_browser:
            webbrowser.open(url)
        return

    try:
        APP.db = Database(args.db)
    except SchemaTooNew as e:
        print(str(e))
        sys.exit(1)
    if APP.db.upgraded_from:
        print('Đã nâng cấp dữ liệu lên phiên bản quản lý nhiều nhà (bản cũ được sao lưu trong data/backups).')
    APP.data_dir = Path(args.db).resolve().parent
    APP.backup_dir = APP.data_dir / 'backups'

    if args.set_pin is not None:
        pin = args.set_pin.strip()
        if not re.fullmatch(r'\d{4,8}', pin):
            print('Mã PIN phải gồm 4 đến 8 chữ số.')
            sys.exit(1)
        remote = dict(APP.db.get_settings()['remote'])
        remote['pin_salt'] = secrets.token_hex(16)
        remote['pin_hash'] = hash_pin(pin, remote['pin_salt'])
        remote['enabled'] = True
        with APP.db.transaction():
            APP.db.set_setting('remote', remote)
            APP.db.x('DELETE FROM sessions WHERE user_id IS NULL')
        print('Đã đặt mã PIN của chủ nhà và bật đăng nhập từ thiết bị khác.')
        return

    if APP.server_mode and not APP.db.get_settings()['remote'].get('pin_hash'):
        print('Chế độ máy chủ cần mã PIN của chủ nhà để đăng nhập. Hãy đặt mã PIN trước, ví dụ:')
        print(f'  python3 {Path(__file__).name} --db {args.db} --set-pin 12345678')
        sys.exit(1)

    if args.import_excel:
        if APP.db.q1('SELECT id FROM rooms LIMIT 1'):
            print('Đã sao lưu dữ liệu hiện tại:', make_backup('truoc-nhap-excel').name)
        first = APP.db.q1('SELECT id FROM properties ORDER BY active DESC, sort, id LIMIT 1')
        report = xlsx_import.import_workbook(APP.db, Path(args.import_excel).read_bytes(), first['id'])
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return

    if APP.server_mode:
        host = args.host or '0.0.0.0'
        args.no_browser = True
    else:
        host = args.host or ('0.0.0.0' if APP.db.get_settings()['remote'].get('enabled') else '127.0.0.1')
    server = None
    for port in range(args.port, args.port + 20):
        try:
            server = Server((host, port), Handler)
            break
        except OSError:
            if running_app(port, args.db) is not None:
                url = f'http://localhost:{port}'
                print(f'App đã đang chạy tại {url}')
                if not args.no_browser:
                    webbrowser.open(url)
                return
    if server is None:
        print('Không tìm được cổng trống để chạy app.')
        sys.exit(1)

    APP.server = server
    APP.port = server.server_address[1]
    APP.bound_host = host
    threading.Thread(target=backup_loop, daemon=True).start()
    remote_on = host != '127.0.0.1' and not APP.server_mode
    if remote_on:
        APP.keep_awake.start()

    url = f'http://localhost:{APP.port}'
    line = '=' * 64
    print(line)
    print('  APP QUẢN LÝ NHÀ TRỌ đang chạy')
    print(f'  Mở trên máy này:      {url}')
    if remote_on:
        for u in [f'http://{ip}:{APP.port}' for ip in lan_ips()]:
            print(f'  Mở trên điện thoại:   {u}   (cùng mạng Wi-Fi)')
        for u in tailscale_urls(APP.port):
            print(f'  Mở khi đi xa:         {u}   (qua Tailscale)')
        if APP.keep_awake.active:
            print('  Máy tính sẽ không tự ngủ trong khi app đang chạy.')
    if APP.server_mode:
        print(f'  Chế độ máy chủ: lắng nghe tại {host}:{APP.port}. Mọi người đều phải đăng nhập;')
        print('  chủ nhà dùng mã PIN, người quản lý dùng tài khoản riêng.')
    print(f'  Dữ liệu lưu tại:      {Path(args.db)}')
    print('  Giữ cửa sổ này mở trong khi dùng app. Đóng cửa sổ (hoặc Ctrl+C) để tắt.')
    print(line, flush=True)
    if not args.no_browser:
        open_browser(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nĐã tắt app.')
    finally:
        APP.keep_awake.stop()
        server.server_close()


if __name__ == '__main__':
    main()
