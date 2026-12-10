"""Nghiệp vụ: kiểm tra dữ liệu, tính tiền hoá đơn, phân bổ thanh toán và công nợ."""
import datetime
import json
import math
import re
from collections import defaultdict

ROUNDING_MODES = ('none', 'down1000', 'nearest1000', 'up1000')
PAYMENT_METHODS = ('Tiền mặt', 'Chuyển khoản', 'Trừ cọc', 'Khác', '')


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


# ---------------------------------------------------------------------------
# Kiểm tra & chuẩn hoá dữ liệu đầu vào
# ---------------------------------------------------------------------------
def text(value, maxlen=500):
    if value is None:
        return ''
    return str(value).strip()[:maxlen]


def integer(value, field, *, required=False, minimum=None, default=None):
    if value is None or (isinstance(value, str) and value.strip() == ''):
        if required:
            raise ApiError(400, f'Vui lòng nhập {field}.')
        return default
    if isinstance(value, bool):
        raise ApiError(400, f'{field} không hợp lệ.')
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ApiError(400, f'{field} không hợp lệ.') from None
    if math.isnan(number) or math.isinf(number):
        raise ApiError(400, f'{field} không hợp lệ.')
    number = int(math.floor(number + 0.5))
    if minimum is not None and number < minimum:
        raise ApiError(400, f'{field} không được nhỏ hơn {minimum:,}.'.replace(',', '.'))
    if abs(number) > 100_000_000_000:
        raise ApiError(400, f'{field} quá lớn.')
    return number


def real(value, field, *, minimum=None):
    if value is None or (isinstance(value, str) and value.strip() == ''):
        return None
    if isinstance(value, bool):
        raise ApiError(400, f'{field} không hợp lệ.')
    try:
        number = float(value)
    except (TypeError, ValueError):
        raise ApiError(400, f'{field} không hợp lệ.') from None
    if math.isnan(number) or math.isinf(number):
        raise ApiError(400, f'{field} không hợp lệ.')
    if minimum is not None and number < minimum:
        raise ApiError(400, f'{field} không được nhỏ hơn {minimum}.')
    return round(number, 3)


def date_str(value, field, *, required=False):
    if value is None or str(value).strip() == '':
        if required:
            raise ApiError(400, f'Vui lòng nhập {field}.')
        return None
    try:
        return datetime.date.fromisoformat(str(value).strip()[:10]).isoformat()
    except ValueError:
        raise ApiError(400, f'{field} không hợp lệ.') from None


PERIOD_RE = re.compile(r'^(\d{4})-(\d{2})$')


def period_str(value, field='kỳ hoá đơn'):
    m = PERIOD_RE.match(str(value or '').strip())
    if not m or not 1 <= int(m.group(2)) <= 12:
        raise ApiError(400, f'{field} không hợp lệ (định dạng YYYY-MM).')
    return m.group(0)


def period_label(period):
    year, month = period.split('-')
    return f'{month}/{year}'


# ---------------------------------------------------------------------------
# Tính tiền hoá đơn
# ---------------------------------------------------------------------------
def half_up(x):
    return int(math.floor(x + 0.5))


def usage(old, new):
    if old is None or new is None:
        return 0.0
    return new - old


def apply_rounding(amount, mode):
    if mode == 'down1000':
        return (amount // 1000) * 1000
    if mode == 'up1000':
        return -((-amount) // 1000) * 1000
    if mode == 'nearest1000':
        return half_up(amount / 1000) * 1000
    return amount


def calc_invoice(inv, rounding_mode='none'):
    """Tính các khoản tiền của hoá đơn. `inv` đã được chuẩn hoá."""
    elec_amount = half_up(usage(inv['elec_old'], inv['elec_new']) * inv['elec_price'])
    water_amount = half_up(usage(inv['water_old'], inv['water_new']) * inv['water_price'])
    fees_amount = sum(int(f['amount']) for f in inv['fees'])
    subtotal = inv['rent'] + elec_amount + water_amount + fees_amount + inv['adjust']
    total = apply_rounding(subtotal, rounding_mode)
    return {
        'elec_amount': elec_amount,
        'water_amount': water_amount,
        'fees_amount': fees_amount,
        'rounding': total - subtotal,
        'total': total,
    }


def normalize_fees(raw):
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ApiError(400, 'Danh sách phí không hợp lệ.')
    if len(raw) > 30:
        raise ApiError(400, 'Quá nhiều dòng phí.')
    fees = []
    for item in raw:
        if not isinstance(item, dict):
            raise ApiError(400, 'Dòng phí không hợp lệ.')
        name = text(item.get('name'), 100)
        amount = integer(item.get('amount'), f'số tiền phí "{name or "?"}"', default=0)
        if not name and not amount:
            continue
        if not name:
            raise ApiError(400, 'Vui lòng nhập tên cho từng khoản phí.')
        fees.append({'name': name, 'amount': amount, 'detail': text(item.get('detail'), 200)})
    return fees


def check_readings(old, new, label):
    if old is not None and new is not None and new < old:
        raise ApiError(400, f'Chỉ số {label} mới ({fmt_num(new)}) nhỏ hơn chỉ số cũ ({fmt_num(old)}).')


def fmt_num(x):
    if x is None:
        return ''
    if float(x).is_integer():
        return str(int(x))
    return f'{x:g}'


def fmt_money(n):
    return f'{int(n):,}'.replace(',', '.')


# ---------------------------------------------------------------------------
# Trạng thái tổng hợp (phân bổ thanh toán theo FIFO cho từng người thuê)
# ---------------------------------------------------------------------------
def account_key(tenant_id, room_id):
    return ('t', tenant_id) if tenant_id else ('r', room_id)


def compute_state(db):
    rooms = db.q('SELECT * FROM rooms ORDER BY code COLLATE NOCASE')
    tenants = db.q('SELECT * FROM tenants ORDER BY id')
    invoices = db.q('SELECT * FROM invoices ORDER BY period, issue_date, id')
    payments = db.q('SELECT * FROM payments ORDER BY date, id')
    transactions = db.q('SELECT * FROM transactions ORDER BY date, id')

    for room in rooms:
        room['services'] = json.loads(room['services']) if room['services'] else None
    for inv in invoices:
        try:
            inv['fees'] = json.loads(inv['fees'] or '[]')
        except ValueError:
            inv['fees'] = []

    # Mỗi tài khoản (người thuê, hoặc phòng nếu không có người thuê) có một hàng đợi các lần
    # thu theo ngày. Tiền được trừ vào hoá đơn cũ nhất trước. Hoá đơn ghi lại đã lấy bao nhiêu
    # từ lần thu nào (allocs), lần thu ghi lại đã trừ vào hoá đơn nào và còn dư bao nhiêu.
    queues = defaultdict(list)
    heads = defaultdict(int)
    paid_sum = defaultdict(int)
    for p in payments:
        key = account_key(p['tenant_id'], p['room_id'])
        p['allocs'] = []
        p['unapplied'] = p['amount']
        queues[key].append(p)
        paid_sum[key] += p['amount']

    billed = defaultdict(int)
    debt_before = defaultdict(int)
    invoice_count = defaultdict(int)
    for inv in invoices:
        key = account_key(inv['tenant_id'], inv['room_id'])
        total = inv['total']
        need = max(total, 0)
        inv['allocs'] = []
        queue = queues[key]
        while need > 0 and heads[key] < len(queue):
            p = queue[heads[key]]
            take = min(need, p['unapplied'])
            p['unapplied'] -= take
            need -= take
            p['allocs'].append([inv['id'], take])
            inv['allocs'].append([p['id'], take])
            if p['unapplied'] <= 0:
                heads[key] += 1
        alloc = max(total, 0) - need
        inv['paid'] = alloc
        inv['remaining'] = total - alloc
        inv['prev_debt'] = debt_before[key]
        inv['due'] = inv['remaining'] + inv['prev_debt']
        debt_before[key] += inv['remaining']
        if inv['remaining'] <= 0:
            inv['status'] = 'paid'
        elif alloc > 0:
            inv['status'] = 'partial'
        else:
            inv['status'] = 'unpaid'
        billed[key] += total
        invoice_count[key] += 1

    for t in tenants:
        key = ('t', t['id'])
        t['billed'] = billed[key]
        t['paid'] = paid_sum[key]
        t['balance'] = billed[key] - paid_sum[key]   # > 0: còn nợ, < 0: trả dư
        t['invoice_count'] = invoice_count[key]

    active_by_room = defaultdict(list)
    for t in tenants:
        if t['status'] == 'active':
            active_by_room[t['room_id']].append(t['id'])
    for room in rooms:
        room['tenant_ids'] = active_by_room.get(room['id'], [])
        room['status'] = 'occupied' if room['tenant_ids'] else 'vacant'
        key = ('r', room['id'])
        room['orphan_balance'] = billed[key] - paid_sum[key]

    return {
        'rooms': rooms,
        'tenants': tenants,
        'invoices': invoices,
        'payments': payments,
        'transactions': transactions,
    }


def tenant_balance(db, tenant_id):
    inv = db.q1('SELECT COALESCE(SUM(total), 0) AS s FROM invoices WHERE tenant_id = ?', (tenant_id,))
    pay = db.q1('SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE tenant_id = ?', (tenant_id,))
    return inv['s'] - pay['s']
