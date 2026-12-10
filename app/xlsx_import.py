"""Nhập dữ liệu từ file Excel quản lý phòng trọ (mẫu cũ) vào app.

Đọc các sheet: Cài đặt, Danh sách phòng, Người thuê, Hoá đơn, Thu chi.
Chỉ dùng thư viện chuẩn của Python.
"""
import copy
import datetime
import io
import json
import re
import unicodedata
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from itertools import combinations

from logic import compute_state, fmt_money, half_up, period_label

NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
NS = {'m': NS_MAIN}
EXCEL_EPOCH = datetime.date(1899, 12, 30)
DEBT_RE = re.compile(r'\b(con|thieu|no)\b')
MOVEOUT_RE = re.compile(r'\btra phong\b')

BANK_HINTS = [
    ('970422', ['mbbank', 'mb bank', 'quan doi', 'mb']),
    ('970436', ['vietcombank', 'ngoai thuong', 'vcb']),
    ('970415', ['vietinbank', 'cong thuong']),
    ('970418', ['bidv', 'dau tu va phat trien']),
    ('970405', ['agribank', 'nong nghiep']),
    ('970407', ['techcombank', 'ky thuong', 'tcb']),
    ('970416', ['acb', 'a chau']),
    ('970432', ['vpbank', 'thinh vuong']),
    ('970423', ['tpbank', 'tien phong']),
    ('970403', ['sacombank', 'sai gon thuong tin']),
    ('970437', ['hdbank']),
    ('970441', ['vib']),
    ('970443', ['shb']),
    ('970431', ['eximbank', 'xuat nhap khau']),
    ('970426', ['msb', 'hang hai']),
    ('970448', ['ocb', 'phuong dong']),
    ('970440', ['seabank', 'dong nam a']),
    ('970449', ['lpbank', 'lienvietpostbank', 'loc phat']),
]


class ImportError_(Exception):
    pass


# ---------------------------------------------------------------------------
# Đọc file .xlsx
# ---------------------------------------------------------------------------
def norm(value):
    s = unicodedata.normalize('NFD', str(value or '')).lower().replace('đ', 'd')
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.sub(r'\s+', ' ', s).strip()


def col_index(ref):
    m = re.match(r'([A-Z]+)', ref or '')
    if not m:
        return None
    n = 0
    for ch in m.group(1):
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def parse_sheet(xml_bytes, shared):
    root = ET.fromstring(xml_bytes)
    data = root.find('m:sheetData', NS)
    rows = []
    if data is None:
        return rows
    for row in data.findall('m:row', NS):
        cells, pos = {}, -1
        for c in row.findall('m:c', NS):
            idx = col_index(c.get('r'))
            pos = idx if idx is not None else pos + 1
            kind = c.get('t')
            v = c.find('m:v', NS)
            value = None
            if kind == 's':
                if v is not None and v.text and v.text.isdigit() and int(v.text) < len(shared):
                    value = shared[int(v.text)]
            elif kind == 'inlineStr':
                node = c.find('m:is', NS)
                if node is not None:
                    value = ''.join(t.text or '' for t in node.iter(f'{{{NS_MAIN}}}t'))
            elif kind == 'str':
                value = v.text if v is not None else None
            elif kind == 'b':
                value = None
            elif kind == 'e':
                value = None
            elif v is not None and v.text not in (None, ''):
                try:
                    value = float(v.text)
                except ValueError:
                    value = v.text
            if isinstance(value, str):
                value = value.strip() or None
            if value is not None:
                cells[pos] = value
        rows.append(cells)
    return rows


def read_workbook(data):
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        raise ImportError_('File không phải định dạng Excel .xlsx hợp lệ.') from None
    if sum(i.file_size for i in z.infolist()) > 400 * 1024 * 1024:
        raise ImportError_('File Excel quá lớn.')
    names = set(z.namelist())
    if 'xl/workbook.xml' not in names:
        raise ImportError_('File không phải định dạng Excel .xlsx hợp lệ.')
    shared = []
    if 'xl/sharedStrings.xml' in names:
        root = ET.fromstring(z.read('xl/sharedStrings.xml'))
        for si in root.findall('m:si', NS):
            parts = []
            for node in si.iter():
                if node.tag == f'{{{NS_MAIN}}}rPh':   # bỏ phần phiên âm
                    continue
                if node.tag == f'{{{NS_MAIN}}}t':
                    parts.append(node.text or '')
            shared.append(''.join(parts))
    workbook = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    relmap = {r.get('Id'): r.get('Target') for r in rels}
    sheets = {}
    sheets_node = workbook.find('m:sheets', NS)
    for s in (sheets_node if sheets_node is not None else []):
        target = relmap.get(s.get(f'{{{NS_REL}}}id'), '') or ''
        path = target.lstrip('/') if target.startswith('/') else 'xl/' + target
        parts = []
        for part in path.split('/'):
            if part == '..':
                if parts:
                    parts.pop()
            elif part and part != '.':
                parts.append(part)
        path = '/'.join(parts)
        if path in names:
            sheets[s.get('name')] = parse_sheet(z.read(path), shared)
    return sheets


# ---------------------------------------------------------------------------
# Chuyển đổi giá trị
# ---------------------------------------------------------------------------
def num(value):
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    s = str(value).strip().replace(' ', '').replace('đ', '').replace('Đ', '')
    if re.fullmatch(r'-?\d{1,3}([.,]\d{3})+', s):
        s = re.sub(r'[.,]', '', s)
    s = s.replace(',', '.')
    try:
        return float(s)
    except ValueError:
        return None


def money(value):
    n = num(value)
    return half_up(n) if n is not None else None


def to_date(value):
    if value is None:
        return None
    if isinstance(value, (int, float)):
        if 1 <= value < 2958466:
            return (EXCEL_EPOCH + datetime.timedelta(days=int(value))).isoformat()
        return None
    s = str(value).strip()
    m = re.fullmatch(r'(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})', s)
    if m:
        d, mo, y = (int(x) for x in m.groups())
        if y < 100:
            y += 2000
        try:
            return datetime.date(y, mo, d).isoformat()
        except ValueError:
            return None
    m = re.match(r'(\d{4})-(\d{1,2})-(\d{1,2})', s)
    if m:
        try:
            return datetime.date(*(int(x) for x in m.groups())).isoformat()
        except ValueError:
            return None
    n = num(s)
    return to_date(n) if n is not None else None


def cell_text(value):
    if value is None:
        return ''
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else str(value)
    return str(value).strip()


def phone_text(value):
    s = cell_text(value).replace(' ', '').replace('.', '')
    if s.isdigit() and len(s) == 9:
        s = '0' + s
    return s


def id_text(value):
    s = cell_text(value).replace(' ', '')
    if s.isdigit() and len(s) == 11:
        s = s.zfill(12)
    elif s.isdigit() and len(s) == 8:
        s = s.zfill(9)
    return s


def find_sheet(sheets, *candidates):
    by_norm = {norm(name): name for name in sheets}
    for cand in candidates:
        if norm(cand) in by_norm:
            return sheets[by_norm[norm(cand)]]
    return None


def find_header(rows, must_have, scan=15):
    for idx, cells in enumerate(rows[:scan]):
        header = {col: norm(v) for col, v in cells.items() if isinstance(v, str)}
        values = set(header.values())
        if all(any(v.startswith(m) for v in values) for m in must_have):
            return idx, header
    return None, None


def map_columns(header, spec):
    result, used = {}, set()
    for key, prefixes in spec:
        for prefix in prefixes:
            for col in sorted(header):
                if col not in used and header[col].startswith(prefix):
                    result[key] = col
                    used.add(col)
                    break
            if key in result:
                break
    return result


def find_label_value(rows, labels):
    for cells in rows:
        for col in sorted(cells):
            v = cells[col]
            if isinstance(v, str) and norm(v).rstrip(':') in labels:
                for c2 in sorted(k for k in cells if k > col):
                    return cells[c2]
    return None


def detect_bin(bank_name):
    n = norm(bank_name)
    for bin_code, hints in BANK_HINTS:
        for hint in hints:
            if re.search(r'\b' + re.escape(hint) + r'\b', n):
                return bin_code
    return ''


def fee_lines(total, services):
    if not total:
        return []
    priced = [(s['name'], s['price']) for s in services if s.get('price')]
    for size in range(len(priced), 0, -1):
        for combo in combinations(priced, size):
            if sum(p for _, p in combo) == total:
                return [{'name': n, 'amount': p, 'detail': ''} for n, p in combo]
    return [{'name': 'Phí dịch vụ', 'amount': total, 'detail': ''}]


# ---------------------------------------------------------------------------
# Nhập dữ liệu
# ---------------------------------------------------------------------------
INVOICE_COLUMNS = [
    ('month', ['thang', 'ky']), ('room', ['ma phong']),
    ('e_old', ['so dien dau', 'chi so dien dau', 'dien dau']),
    ('e_new', ['so dien cuoi', 'chi so dien cuoi', 'dien cuoi']),
    ('e_price', ['don gia dien']),
    ('w_old', ['so nuoc dau', 'chi so nuoc dau', 'nuoc dau']),
    ('w_new', ['so nuoc cuoi', 'chi so nuoc cuoi', 'nuoc cuoi']),
    ('w_price', ['don gia nuoc']),
    ('fees', ['phi khac', 'phi dich vu']),
    ('rent', ['gia thue', 'tien phong', 'tien thue']),
    ('total', ['tong cong', 'tong tien']),
    ('paid', ['da thanh toan', 'da thu', 'da tra']),
    ('note', ['ghi chu']),
]
ROOM_COLUMNS = [('code', ['ma phong']), ('name', ['ten/so phong', 'ten phong', 'so phong']),
                ('area', ['dien tich']), ('rent', ['gia thue']), ('note', ['ghi chu'])]
TENANT_COLUMNS = [('room', ['ma phong']), ('name', ['ho va ten', 'ho ten', 'ten nguoi thue']),
                  ('phone', ['so dien thoai', 'sdt', 'dien thoai']), ('id_number', ['cccd', 'cmnd', 'so cccd']),
                  ('occupants', ['so nguoi']), ('start', ['ngay bat dau']), ('end', ['ngay ket thuc']),
                  ('deposit', ['tien coc']), ('note', ['ghi chu'])]
TX_COLUMNS = [('date', ['ngay']), ('type', ['loai']), ('room', ['ma phong']), ('category', ['danh muc']),
              ('content', ['noi dung', 'dien giai']), ('amount', ['so tien']), ('note', ['ghi chu'])]


def import_workbook(db, data, property_id):
    """Nhập file Excel vào một nhà: thay toàn bộ phòng, người thuê, hoá đơn, thu chi của nhà đó."""
    sheets = read_workbook(data)
    report = {'counts': {}, 'notes': [], 'review': [], 'warnings': [], 'property_id': property_id}
    prop = db.get_property(property_id)
    if not prop:
        raise ImportError_('Không tìm thấy nhà để nhập dữ liệu.')
    # Ghép cài đặt chung và cài đặt riêng của nhà thành một bộ như phiên bản một nhà.
    settings = {**db.get_settings(), **prop['settings'],
                'property': {'name': prop['name'], 'address': prop['address'],
                             'phone': prop['phone'], 'owner': prop['owner']}}

    # ----- Cài đặt -----
    cfg_rows = find_sheet(sheets, 'Cài đặt', 'Cai dat', 'Settings') or []
    services = []
    for cells in cfg_rows:
        label = norm(cells.get(0))
        value = money(cells.get(1))
        if not label or value is None:
            continue
        if 'gia dien' in label:
            settings['prices']['electricity'] = value
        elif 'gia nuoc' in label:
            settings['prices']['water'] = value
        elif 'internet' in label or 'wifi' in label:
            services.append({'id': 'internet', 'name': 'Internet', 'price': value,
                             'per': 'person' if 'nguoi' in label else 'room'})
        elif re.search(r'\brac\b', label):
            services.append({'id': 'rac', 'name': 'Rác', 'price': value,
                             'per': 'person' if 'nguoi' in label else 'room'})
        elif re.search(r'\bxe\b', label):
            services.append({'id': 'gui-xe', 'name': 'Gửi xe', 'price': value,
                             'per': 'person' if 'nguoi' in label else 'room'})
    if services:
        settings['services'] = services

    invoice_sheet = find_sheet(sheets, 'Hoá đơn', 'Hóa đơn', 'Hoa don') or []
    account = find_label_value(invoice_sheet, {'stk', 'so tai khoan', 'so tk'})
    bank_name = find_label_value(invoice_sheet, {'ngan hang'})
    holder = find_label_value(invoice_sheet, {'chu tk', 'chu tai khoan'})
    if account:
        settings['bank']['account'] = cell_text(account).replace(' ', '')
    if bank_name:
        settings['bank']['bank_name'] = cell_text(bank_name)
        settings['bank']['bin'] = detect_bin(bank_name) or settings['bank'].get('bin', '')
    if holder:
        settings['bank']['holder'] = cell_text(holder)
        if settings['property'].get('name') in ('', 'Nhà trọ của tôi') or \
                re.fullmatch(r'Nhà \d+', settings['property'].get('name') or ''):
            short = re.sub(r'^\s*(hộ kinh doanh|hkd)\s+', '', cell_text(holder), flags=re.I).strip()
            if short:
                settings['property']['name'] = short.title()

    with db.transaction():
        db.wipe_property(property_id)

        # ----- Phòng -----
        rooms_by_code = {}
        room_rows = find_sheet(sheets, 'Danh sách phòng', 'Danh sach phong', 'Phòng') or []
        h_idx, header = find_header(room_rows, ['ma phong'])
        if h_idx is not None:
            cols = map_columns(header, ROOM_COLUMNS)
            for cells in room_rows[h_idx + 1:]:
                code = cell_text(cells.get(cols.get('code')))
                if not code or code in rooms_by_code:
                    continue
                room = {'code': code, 'name': cell_text(cells.get(cols.get('name'))) or code,
                        'area': num(cells.get(cols.get('area'))), 'rent': money(cells.get(cols.get('rent'))) or 0,
                        'note': cell_text(cells.get(cols.get('note')))}
                room['id'] = db.x('INSERT INTO rooms (property_id, code, name, area, rent, note) '
                                  'VALUES (?, ?, ?, ?, ?, ?)',
                                  (property_id, room['code'], room['name'], room['area'], room['rent'], room['note']))
                rooms_by_code[code] = room

        def ensure_room(code):
            if code not in rooms_by_code:
                rid = db.x('INSERT INTO rooms (property_id, code, name, rent) VALUES (?, ?, ?, 0)',
                           (property_id, code, code))
                rooms_by_code[code] = {'id': rid, 'code': code, 'name': code, 'rent': 0}
                report['warnings'].append(f'Tự tạo phòng {code} (có trong hoá đơn/người thuê nhưng chưa có '
                                          'trong Danh sách phòng). Vui lòng cập nhật giá thuê.')
            return rooms_by_code[code]

        # ----- Người thuê (danh sách hiện tại) -----
        current_tenant = {}
        tenant_rows = find_sheet(sheets, 'Người thuê', 'Nguoi thue') or []
        h_idx, header = find_header(tenant_rows, ['ma phong'])
        tenant_count = 0
        if h_idx is not None:
            cols = map_columns(header, TENANT_COLUMNS)
            for cells in tenant_rows[h_idx + 1:]:
                code = cell_text(cells.get(cols.get('room')))
                if not code:
                    continue
                room = ensure_room(code)
                name = cell_text(cells.get(cols.get('name')))
                note = cell_text(cells.get(cols.get('note')))
                if not name:
                    name = f'Khách phòng {code}'
                    note = (note + '\n' if note else '') + 'Chưa có tên trong file Excel — vui lòng cập nhật.'
                    report['review'].append({'room': code, 'message': f'Phòng {code} chưa có tên người thuê. '
                                                                      'Hãy vào mục Người thuê để cập nhật.'})
                occupants = num(cells.get(cols.get('occupants')))
                start = to_date(cells.get(cols.get('start')))
                end = to_date(cells.get(cols.get('end')))
                if start and end and end < start:
                    end = None
                tid = db.x('INSERT INTO tenants (room_id, name, phone, id_number, occupants, start_date, end_date, '
                           'deposit, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                           (room['id'], name, phone_text(cells.get(cols.get('phone'))),
                            id_text(cells.get(cols.get('id_number'))),
                            max(1, int(occupants)) if occupants else 1, start, end,
                            money(cells.get(cols.get('deposit'))) or 0, note))
                current_tenant.setdefault(code, tid)
                tenant_count += 1

        # ----- Hoá đơn -----
        h_idx, header = find_header(invoice_sheet, ['ma phong'])
        inv_items = []
        if h_idx is not None:
            cols = map_columns(header, INVOICE_COLUMNS)
            for order, cells in enumerate(invoice_sheet[h_idx + 1:]):
                code = cell_text(cells.get(cols.get('room')))
                issue = to_date(cells.get(cols.get('month')))
                if not code or not issue or code.lower() in ('tổng', 'tong'):
                    continue
                room = ensure_room(code)
                e_old, e_new = num(cells.get(cols.get('e_old'))), num(cells.get(cols.get('e_new')))
                w_old, w_new = num(cells.get(cols.get('w_old'))), num(cells.get(cols.get('w_new')))
                if e_old is not None and e_new is not None and e_new < e_old:
                    report['warnings'].append(f'Hoá đơn {code} {issue[:7]}: chỉ số điện mới nhỏ hơn cũ, đã bỏ qua.')
                    e_old = e_new = None
                if w_old is not None and w_new is not None and w_new < w_old:
                    report['warnings'].append(f'Hoá đơn {code} {issue[:7]}: chỉ số nước mới nhỏ hơn cũ, đã bỏ qua.')
                    w_old = w_new = None
                e_price = money(cells.get(cols.get('e_price')))
                w_price = money(cells.get(cols.get('w_price')))
                e_price = settings['prices']['electricity'] if e_price is None else e_price
                w_price = settings['prices']['water'] if w_price is None else w_price
                elec = half_up((e_new - e_old) * e_price) if e_old is not None and e_new is not None else 0
                water = half_up((w_new - w_old) * w_price) if w_old is not None and w_new is not None else 0
                fees_total = money(cells.get(cols.get('fees'))) or 0
                rent_listed = money(cells.get(cols.get('rent')))
                total = money(cells.get(cols.get('total')))
                if total is None:
                    total = (rent_listed if rent_listed is not None else room['rent']) + elec + water + fees_total
                rent = total - elec - water - fees_total
                adjust = 0
                if rent < 0:
                    rent = rent_listed or 0
                    adjust = total - (rent + elec + water + fees_total)
                note = cell_text(cells.get(cols.get('note')))
                inv_items.append({
                    'order': order, 'code': code, 'room': room, 'issue': issue, 'period': issue[:7],
                    'e_old': e_old, 'e_new': e_new, 'e_price': e_price, 'elec': elec,
                    'w_old': w_old, 'w_new': w_new, 'w_price': w_price, 'water': water,
                    'fees': fee_lines(fees_total, settings['services']), 'fees_total': fees_total,
                    'rent': rent, 'adjust': adjust, 'total': total,
                    'paid': money(cells.get(cols.get('paid'))) or 0, 'note': note,
                })

        by_room = defaultdict(list)
        for item in inv_items:
            by_room[item['code']].append(item)

        former_count = 0
        waived = []
        payments_count = 0
        for code, items in by_room.items():
            items.sort(key=lambda it: (it['issue'], it['order']))
            segment = 0
            for it in items:
                it['segment'] = segment
                it['moveout'] = bool(MOVEOUT_RE.search(norm(it['note'])))
                if it['moveout']:
                    segment += 1
            room = rooms_by_code[code]
            seg_tenant = {}
            for seg in range(segment + 1):
                seg_items = [it for it in items if it['segment'] == seg]
                if seg == segment:
                    tid = current_tenant.get(code)
                    if tid is None and seg_items:
                        tid = db.x('INSERT INTO tenants (room_id, name, note) VALUES (?, ?, ?)',
                                   (room['id'], f'Khách phòng {code}',
                                    'Tạo tự động khi nhập Excel — vui lòng cập nhật thông tin.'))
                        current_tenant[code] = tid
                        tenant_count += 1
                    seg_tenant[seg] = tid
                elif seg_items:
                    last = seg_items[-1]
                    name = f'Khách cũ phòng {code}' + (f' ({seg + 1})' if seg > 0 else '')
                    note = ('Tạo tự động khi nhập từ Excel: khách thuê trước ghi chú "'
                            f'{last["note"]}" ở hoá đơn tháng {period_label(last["period"])}.')
                    tid = db.x('INSERT INTO tenants (room_id, name, status, move_out_date, note) '
                               "VALUES (?, ?, 'left', ?, ?)", (room['id'], name, last['issue'], note))
                    seg_tenant[seg] = tid
                    former_count += 1

            for it in items:
                tid = seg_tenant.get(it['segment'])
                tname = db.q1('SELECT name FROM tenants WHERE id = ?', (tid,))['name'] if tid else ''
                adjust, adjust_note = it['adjust'], ''
                diff = it['total'] - it['paid']
                if it['paid'] > 0 and diff > 0 and not it['moveout'] and not DEBT_RE.search(norm(it['note'])):
                    adjust -= diff
                    if diff <= 1000:
                        adjust_note = 'Làm tròn'
                    else:
                        adjust_note = f'Giảm trừ: {it["note"]}' if it['note'] else 'Giảm trừ theo số tiền thực thu'
                    waived.append((code, it['period'], diff, it['note']))
                total = it['total'] + (adjust - it['adjust'])
                rent_note = it['note'] if (it['note'] and it['rent'] != room['rent']) else ''
                inv_id = db.x(
                    'INSERT INTO invoices (room_id, tenant_id, tenant_name, period, issue_date, elec_old, elec_new, '
                    'elec_price, water_old, water_new, water_price, rent, rent_note, fees, adjust, adjust_note, '
                    'elec_amount, water_amount, fees_amount, rounding, total, note) '
                    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)',
                    (room['id'], tid, tname, it['period'], it['issue'], it['e_old'], it['e_new'], it['e_price'],
                     it['w_old'], it['w_new'], it['w_price'], it['rent'], rent_note[:200],
                     json.dumps(it['fees'], ensure_ascii=False), adjust, adjust_note[:200], it['elec'],
                     it['water'], it['fees_total'], total, it['note'][:1000]))
                if it['paid'] > 0:
                    db.x("INSERT INTO payments (room_id, tenant_id, invoice_id, date, amount, method, note) "
                         "VALUES (?, ?, ?, ?, ?, '', 'Nhập từ Excel')",
                         (room['id'], tid, inv_id, it['issue'], it['paid']))
                    payments_count += 1

        # Làm tròn phần còn lại rất nhỏ (≤ 1.000đ) sau khi phân bổ thanh toán
        state = compute_state(db)
        rounded_after = 0
        for inv in state['invoices']:
            if 0 < inv['remaining'] <= 1000 and inv['paid'] > 0:
                note = (inv['adjust_note'] + '; ' if inv['adjust_note'] else '') + 'Làm tròn'
                db.x('UPDATE invoices SET adjust = adjust - ?, total = total - ?, adjust_note = ? WHERE id = ?',
                     (inv['remaining'], inv['remaining'], note[:200], inv['id']))
                rounded_after += 1

        # Room services: phòng nào kỳ gần nhất chỉ đóng một phần phí dịch vụ
        for code, items in by_room.items():
            last = items[-1]
            names = sorted(f['name'] for f in last['fees'])
            all_names = sorted(s['name'] for s in settings['services'])
            if last['fees'] and names != all_names and all(f['name'] in all_names for f in last['fees']):
                ids = [s['id'] for s in settings['services'] if s['name'] in names]
                db.x('UPDATE rooms SET services = ? WHERE id = ?', (json.dumps(ids), rooms_by_code[code]['id']))

        # ----- Thu chi -----
        tx_rows = find_sheet(sheets, 'Thu chi', 'Thu-chi', 'Thu chi ') or []
        h_idx, header = find_header(tx_rows, ['loai'])
        tx_items, skipped = [], []
        categories = list(settings['categories'])
        if h_idx is not None:
            cols = map_columns(header, TX_COLUMNS)
            for cells in tx_rows[h_idx + 1:]:
                kind = norm(cells.get(cols.get('type')))
                amount = money(cells.get(cols.get('amount')))
                if kind not in ('thu', 'chi') or not amount or amount <= 0:
                    continue
                content = cell_text(cells.get(cols.get('content'))) or '(không có nội dung)'
                category = cell_text(cells.get(cols.get('category'))) or 'Khác'
                if kind == 'thu' and norm(category) == 'tien phong' and norm(content).startswith('tong thu') \
                        and payments_count:
                    skipped.append((content, amount))
                    continue
                code = cell_text(cells.get(cols.get('room')))
                tx_items.append({'date': to_date(cells.get(cols.get('date'))), 'type': kind,
                                 'room_id': ensure_room(code)['id'] if code else None, 'category': category,
                                 'content': content, 'amount': amount, 'note': cell_text(cells.get(cols.get('note'))),
                                 'estimated': False})
                if category not in categories:
                    categories.append(category)

        years = Counter(it['period'][:4] for it in inv_items)
        ref_year = int(years.most_common(1)[0][0]) if years else datetime.date.today().year
        today = datetime.date.today().isoformat()
        for it in tx_items:
            if it['date']:
                continue
            m = re.search(r'\bthang\s*(\d{1,2})(?:\s*[/\-]\s*(\d{4}))?', norm(it['content']))
            if m and 1 <= int(m.group(1)) <= 12:
                month, year = int(m.group(1)), int(m.group(2)) if m.group(2) else ref_year
                y, mo = (year, month + 1) if month < 12 else (year + 1, 1)
                it['date'] = min(datetime.date(y, mo, 5).isoformat(), today)
                it['estimated'] = True
        for i, it in enumerate(tx_items):
            if it['date']:
                continue
            nxt = next((x['date'] for x in tx_items[i + 1:] if x['date']), None)
            prv = next((x['date'] for x in reversed(tx_items[:i]) if x['date']), None)
            it['date'] = nxt or prv or today
            it['estimated'] = True
        estimated = 0
        for it in tx_items:
            note = it['note']
            if it['estimated']:
                estimated += 1
                note = (note + ' ' if note else '') + '(ngày ước tính khi nhập từ Excel)'
            db.x('INSERT INTO transactions (date, type, property_id, room_id, category, content, amount, note) '
                 'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                 (it['date'], it['type'], property_id, it['room_id'], it['category'][:50], it['content'][:300],
                  it['amount'], note[:500]))
        settings['categories'] = categories

        db.set_property_settings(property_id, {k: settings[k] for k in ('prices', 'services', 'bank')})
        if settings['property'].get('name') and settings['property']['name'] != prop['name']:
            db.x("UPDATE properties SET name = ?, updated_at = datetime('now','localtime') WHERE id = ?",
                 (settings['property']['name'][:100], property_id))
        db.set_setting('categories', categories)

        # ----- Báo cáo kết quả (chỉ tính dữ liệu của nhà vừa nhập) -----
        state = compute_state(db)
        own_rooms = {r['id'] for r in state['rooms'] if r['property_id'] == property_id}
        state = {
            'rooms': [r for r in state['rooms'] if r['id'] in own_rooms],
            'tenants': [t for t in state['tenants'] if t['room_id'] in own_rooms],
            'invoices': [i for i in state['invoices'] if i['room_id'] in own_rooms],
            'payments': [x for x in state['payments'] if x['room_id'] in own_rooms],
            'transactions': [x for x in state['transactions'] if x['property_id'] == property_id],
        }
        tenants = {t['id']: t for t in state['tenants']}
        rooms = {r['id']: r for r in state['rooms']}
        report['counts'] = {
            'rooms': len(state['rooms']),
            'tenants': sum(1 for t in state['tenants'] if t['status'] == 'active'),
            'former_tenants': former_count,
            'invoices': len(state['invoices']),
            'payments': len(state['payments']),
            'transactions': len(state['transactions']),
        }
        small = [w for w in waived if w[2] <= 1000]
        big = [w for w in waived if w[2] > 1000]
        if small or rounded_after:
            report['notes'].append(
                f'{len(small) + rounded_after} hoá đơn có số tiền thu ít hơn tổng tiền không quá 1.000đ '
                '(bạn đã làm tròn khi thu) — app ghi nhận là "Làm tròn" để không phát sinh nợ lẻ.')
        for code, period, diff, note in big:
            report['notes'].append(f'Phòng {code} tháng {period_label(period)}: thu ít hơn {fmt_money(diff)}đ '
                                   f'(ghi chú "{note}") — app ghi nhận là giảm trừ.')
        if skipped:
            report['notes'].append(
                f'Bỏ qua {len(skipped)} dòng "Tổng thu tiền tháng…" ở sheet Thu chi vì app tự tính tiền đã thu '
                'từ từng hoá đơn (tránh cộng trùng).')
        if estimated:
            report['notes'].append(
                f'{estimated} khoản thu chi không có ngày trong Excel — app đã gán ngày ước tính và ghi chú '
                '"(ngày ước tính khi nhập từ Excel)". Bạn nên kiểm tra lại trong mục Thu chi.')
        for t in state['tenants']:
            if t['status'] == 'left' and t['balance'] != 0:
                code = rooms[t['room_id']]['code']
                if t['balance'] > 0:
                    msg = (f'{t["name"]}: còn nợ {fmt_money(t["balance"])}đ. Nếu đã trừ vào tiền cọc hoặc đã '
                           'bỏ qua, hãy mở hoá đơn để ghi nhận thanh toán / miễn giảm.')
                else:
                    msg = f'{t["name"]}: trả dư {fmt_money(-t["balance"])}đ so với hoá đơn.'
                report['review'].append({'room': code, 'message': msg})
            elif t['status'] == 'active' and t['balance'] < 0:
                code = rooms[t['room_id']]['code']
                report['review'].append({'room': code, 'message': (
                    f'Phòng {code} ({t["name"]}) đã trả dư {fmt_money(-t["balance"])}đ — số này sẽ được trừ '
                    'vào hoá đơn kế tiếp.')})
        unpaid = [inv for inv in state['invoices'] if inv['status'] != 'paid'
                  and tenants.get(inv['tenant_id'], {}).get('status') == 'active']
        if unpaid:
            by_period = defaultdict(lambda: [0, 0])
            for inv in unpaid:
                by_period[inv['period']][0] += 1
                by_period[inv['period']][1] += inv['remaining']
            for period, (n, amt) in sorted(by_period.items()):
                report['notes'].append(f'Tháng {period_label(period)}: {n} hoá đơn chưa thu đủ, '
                                       f'tổng còn {fmt_money(amt)}đ.')
        report['warnings'] = report['warnings'][:50]
        report['imported_at'] = datetime.datetime.now().isoformat(timespec='minutes')
        db.set_meta('import_report', json.dumps(report, ensure_ascii=False))
    return report
