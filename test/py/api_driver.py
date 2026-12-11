"""Chạy các chức năng /api/... của máy chủ Python ngay trong tiến trình, để so với bản JS.

Đọc từng dòng JSON từ stdin, trả một dòng JSON ra stdout:
  {"op": "open", "db": ĐƯỜNG_DẪN}                      mở file dữ liệu (nên là bản sao)
  {"op": "random", "seed": 7}                          tạo dữ liệu ngẫu nhiên trong thư mục tạm
  {"op": "user", "id": 11, "name": .., "property_ids": [..]}   thêm người quản lý
  {"op": "req", "method": .., "path": .., "body": .., "as": null | ID_NGƯỜI_QUẢN_LÝ}
  {"op": "dump"}                                       toàn bộ bảng (để nạp cho bản JS)
"""
import io
import json
import sys
import tempfile
import urllib.parse
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'app'))
sys.path.insert(0, str(HERE))

import server  # noqa: E402
from db import Database  # noqa: E402
from logic import ApiError  # noqa: E402
import state_dump  # noqa: E402

TABLES = ('properties', 'rooms', 'tenants', 'invoices', 'payments', 'transactions', 'users', 'handovers',
          'readings', 'activity', 'settings', 'sqlite_sequence')


class FakeHandler:
    def __init__(self, body, ident):
        raw = json.dumps(body).encode() if body is not None else b''
        self.headers = {'X-App': 'nhatro', 'Content-Length': str(len(raw))}
        self.rfile = io.BytesIO(raw)
        self.ident = ident
        self.client_address = ('203.0.113.9', 0)
        self.out = None

    def trusted_local(self):
        return False

    def is_local(self):
        return False

    def client_ip(self):
        return ''

    def identity(self):
        return self.ident


def capture(resp, handler):
    handler.out = (resp.status, json.loads(resp.body.decode('utf-8')))


server.Response.send = capture
server.make_backup = lambda reason: None


def request(method, path, body, as_user):
    if as_user is None:
        ident = {'owner': True, 'user': None}
    else:
        ident = {'owner': False, 'user': server.db().get_user(as_user)}
    h = FakeHandler(body, ident)
    parsed = urllib.parse.urlsplit(path)
    try:
        server.Handler.handle_api(h, method, urllib.parse.unquote(parsed.path), urllib.parse.parse_qs(parsed.query))
    except ApiError as e:
        payload = {'error': e.message}
        if getattr(e, 'extra', None):
            payload.update(e.extra)
        h.out = (e.status, payload)
    except Exception as e:  # lỗi không mong muốn: báo cho bên kiểm thử
        h.out = (500, {'error': f'{type(e).__name__}: {e}'})
    return {'status': h.out[0], 'body': h.out[1]}


def open_db(path):
    server.APP.db = Database(str(path))
    server.APP.server_mode = True


def dump():
    d = server.db()
    out = {}
    for t in TABLES:
        out[t] = d.q(f'SELECT * FROM {t}')
    return out


def main():
    tmp = tempfile.TemporaryDirectory()
    for line in sys.stdin:
        msg = json.loads(line)
        op = msg['op']
        if op == 'open':
            open_db(msg['db'])
            res = {'ok': True}
        elif op == 'random':
            path = Path(tmp.name) / f'r{msg["seed"]}.db'
            state_dump.make_random(path, msg['seed'])
            open_db(path)
            res = {'ok': True}
        elif op == 'user':
            with server.db().transaction():
                server.db().x('INSERT INTO users (id, name, username, pass_hash, pass_salt, property_ids) '
                              'VALUES (?, ?, ?, ?, ?, ?)',
                              (msg['id'], msg['name'], f'u{msg["id"]}', 'x', 'x', json.dumps(msg['property_ids'])))
            res = {'ok': True}
        elif op == 'req':
            res = request(msg['method'], msg['path'], msg.get('body'), msg.get('as'))
        elif op == 'dump':
            res = dump()
        else:
            res = {'error': 'op'}
        sys.stdout.write(json.dumps(res, ensure_ascii=False) + '\n')
        sys.stdout.flush()
    tmp.cleanup()


if __name__ == '__main__':
    main()
