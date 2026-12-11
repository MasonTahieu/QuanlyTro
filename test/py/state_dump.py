"""Xuất dữ liệu thô và kết quả compute_state của bản Python, để so với bản JavaScript.

    python3 state_dump.py --db DUONG_DAN.db --out ra.json      # dữ liệu có sẵn (nên dùng bản sao)
    python3 state_dump.py --random 7 --out ra.json             # dữ liệu ngẫu nhiên, hạt giống 7

Chỉ đọc file .db được đưa vào. Dữ liệu ngẫu nhiên tạo trong thư mục tạm rồi xoá.
"""
import argparse
import json
import random
import sqlite3
import sys
import tempfile
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[2] / 'app'
sys.path.insert(0, str(APP_DIR))

import db as dbmod  # noqa: E402
import logic  # noqa: E402

TABLES = ('rooms', 'tenants', 'invoices', 'payments', 'transactions')


class ReadOnlyDb:
    """Đủ cho compute_state: chỉ cần q()."""

    def __init__(self, path):
        self.conn = sqlite3.connect(f'file:{path}?mode=ro', uri=True)
        self.conn.row_factory = sqlite3.Row

    def q(self, sql, params=()):
        return [dict(r) for r in self.conn.execute(sql, params).fetchall()]


def native_rows(d):
    """Bản ghi thô như sẽ lưu trên Firestore: services/fees là mảng thật."""
    rows = {}
    for t in TABLES:
        items = d.q(f'SELECT * FROM {t}')
        for r in items:
            if t == 'rooms':
                r['services'] = json.loads(r['services']) if r['services'] else None
            if t == 'invoices':
                try:
                    r['fees'] = json.loads(r['fees'] or '[]')
                except ValueError:
                    r['fees'] = []
        rows[t] = items
    return rows


def make_random(path, seed):
    rnd = random.Random(seed)
    dbmod.Database(str(path))  # tạo bảng
    conn = sqlite3.connect(str(path))
    conn.execute('DELETE FROM properties')
    pid_list = []
    for p in range(1, rnd.randint(1, 3) + 1):
        conn.execute('INSERT INTO properties (id, name, code) VALUES (?, ?, ?)', (p, f'Nhà {p}', f'N{p}'))
        pid_list.append(p)
    room_ids = []
    rid = 0
    for p in pid_list:
        for k in range(rnd.randint(2, 8)):
            rid += 1
            code = rnd.choice(['P', 'p', 'A', 'b', 'Phòng ']) + f'{rnd.randint(1, 12):02d}'
            try:
                conn.execute('INSERT INTO rooms (id, property_id, code, rent) VALUES (?, ?, ?, ?)',
                             (rid, p, code, rnd.choice([0, 1500000, 2000000])))
                room_ids.append(rid)
            except sqlite3.IntegrityError:
                pass
    tenant_ids = []
    tid = 0
    for r in room_ids:
        for k in range(rnd.randint(0, 3)):
            tid += 1
            status = rnd.choice(['active', 'active', 'left'])
            conn.execute('INSERT INTO tenants (id, room_id, name, status, deposit) VALUES (?, ?, ?, ?, ?)',
                         (tid, r, f'Khách {tid}', status, rnd.choice([0, 1000000])))
            tenant_ids.append((tid, r))
    periods = ['2026-0' + str(m) for m in range(1, 10)] + ['2026-10', '2026-11', '2026-12']
    inv_ids = []
    for n in range(rnd.randint(5, 80)):
        if tenant_ids and rnd.random() < 0.85:
            t, r = rnd.choice(tenant_ids)
        else:
            t, r = None, rnd.choice(room_ids)
        period = rnd.choice(periods)
        issue = f'{period}-{rnd.choice(["01", "05", "05", "28"])}'
        total = rnd.choice([0, -50000, rnd.randint(1, 50) * 100000, rnd.randint(1, 5000000)])
        fees = json.dumps([{'name': 'Rác', 'amount': 20000, 'detail': ''}]) if rnd.random() < 0.5 else '[]'
        cur = conn.execute('INSERT INTO invoices (room_id, tenant_id, tenant_name, period, issue_date, total, fees) '
                           'VALUES (?, ?, ?, ?, ?, ?, ?)', (r, t, f'Khách {t}' if t else '', period, issue, total, fees))
        inv_ids.append(cur.lastrowid)
    for n in range(rnd.randint(0, 80)):
        if tenant_ids and rnd.random() < 0.85:
            t, r = rnd.choice(tenant_ids)
        else:
            t, r = None, rnd.choice(room_ids)
        date = f'{rnd.choice(periods)}-{rnd.choice(["02", "10", "10", "20"])}'
        amount = rnd.choice([1, 50000, rnd.randint(1, 3000000), 10000000])
        inv = rnd.choice(inv_ids) if inv_ids and rnd.random() < 0.5 else None
        conn.execute('INSERT INTO payments (room_id, tenant_id, invoice_id, date, amount, method) '
                     'VALUES (?, ?, ?, ?, ?, ?)', (r, t, inv, date, amount, rnd.choice(logic.PAYMENT_METHODS)))
    for n in range(rnd.randint(0, 20)):
        date = f'{rnd.choice(periods)}-{rnd.choice(["03", "15"])}'
        p = rnd.choice(pid_list + [None])
        conn.execute('INSERT INTO transactions (date, type, property_id, content, amount) VALUES (?, ?, ?, ?, ?)',
                     (date, rnd.choice(['thu', 'chi']), p, f'Khoản {n}', rnd.randint(1, 900000)))
    conn.commit()
    conn.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--db')
    ap.add_argument('--random', type=int)
    ap.add_argument('--out', required=True)
    args = ap.parse_args()
    if args.random is not None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'r.db'
            make_random(path, args.random)
            d = ReadOnlyDb(path)
            out = {'rows': native_rows(d), 'state': logic.compute_state(d)}
    else:
        d = ReadOnlyDb(args.db)
        out = {'rows': native_rows(d), 'state': logic.compute_state(d)}
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False))


if __name__ == '__main__':
    main()
