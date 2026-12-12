"""Xuất dữ liệu ra file Excel (.xlsx) — tự viết, không cần thư viện ngoài."""
import datetime
import io
import re
import zipfile
from collections import defaultdict
from xml.sax.saxutils import escape

EXCEL_EPOCH = datetime.date(1899, 12, 30)
ILLEGAL_XML = re.compile('[\x00-\x08\x0b\x0c\x0e-\x1f]')
STATUS_LABEL = {'paid': 'Đã thu đủ', 'partial': 'Thu một phần', 'unpaid': 'Chưa thu'}

# Chỉ số style trong styles.xml
S_TEXT, S_HEADER, S_MONEY, S_DATE, S_NUM, S_BOLD_MONEY, S_BOLD, S_MONTH = range(8)  # S_MONTH: tháng, hiện mm/yyyy

STYLES_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="mm/yyyy"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE7EFEA"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8FA39A"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="8">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>"""


def col_letter(idx):
    idx += 1
    letters = ''
    while idx:
        idx, rem = divmod(idx - 1, 26)
        letters = chr(65 + rem) + letters
    return letters


class Sheet:
    def __init__(self, name, columns, filter=False):
        """columns: danh sách (tiêu đề, độ rộng, kiểu) với kiểu ∈ text|money|date|month|num.
        filter: thêm nút lọc ở dòng tiêu đề (sheet danh sách)."""
        self.name = name[:31]
        self.columns = columns
        self.rows = []
        self.filter = filter

    def filter_ref(self):
        if not self.filter or not self.rows:
            return None
        return f'A1:{col_letter(len(self.columns) - 1)}{len(self.rows) + 1}'

    def add(self, values, bold=False):
        self.rows.append((values, bold))

    def _cell(self, ref, value, kind, bold):
        if value is None or value == '':
            return ''
        if kind == 'month' and re.fullmatch(r'\d{4}-\d{2}', str(value)):
            d = datetime.date.fromisoformat(f'{value}-01')
            return f'<c r="{ref}" s="{S_MONTH}"><v>{(d - EXCEL_EPOCH).days}</v></c>'
        if kind == 'date':
            try:
                d = datetime.date.fromisoformat(str(value)[:10])
                return f'<c r="{ref}" s="{S_DATE}"><v>{(d - EXCEL_EPOCH).days}</v></c>'
            except ValueError:
                kind = 'text'
        if kind in ('money', 'num') and isinstance(value, (int, float)) and not isinstance(value, bool):
            style = S_BOLD_MONEY if (bold and kind == 'money') else (S_MONEY if kind == 'money' else S_NUM)
            num = int(value) if float(value).is_integer() else value
            return f'<c r="{ref}" s="{style}"><v>{num}</v></c>'
        txt = escape(ILLEGAL_XML.sub('', str(value)))
        style = S_BOLD if bold else S_TEXT
        return f'<c r="{ref}" t="inlineStr" s="{style}"><is><t xml:space="preserve">{txt}</t></is></c>'

    def xml(self):
        out = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
               '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
               'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
               '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" '
               'activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
               '<sheetFormatPr defaultRowHeight="15"/>', '<cols>']
        for i, (_, width, _) in enumerate(self.columns, start=1):
            out.append(f'<col min="{i}" max="{i}" width="{width}" customWidth="1"/>')
        out.append('</cols><sheetData>')
        header = ''.join(
            f'<c r="{col_letter(i)}1" t="inlineStr" s="{S_HEADER}"><is><t>{escape(h)}</t></is></c>'
            for i, (h, _, _) in enumerate(self.columns))
        out.append(f'<row r="1" ht="30" customHeight="1">{header}</row>')
        for r, (values, bold) in enumerate(self.rows, start=2):
            cells = ''.join(
                self._cell(f'{col_letter(i)}{r}', v, self.columns[i][2] if i < len(self.columns) else 'text', bold)
                for i, v in enumerate(values))
            out.append(f'<row r="{r}">{cells}</row>')
        out.append('</sheetData>')
        if self.filter_ref():
            out.append(f'<autoFilter ref="{self.filter_ref()}"/>')
        out.append('</worksheet>')
        return ''.join(out)


def write_xlsx(sheets):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        overrides = ''.join(
            f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            for i in range(1, len(sheets) + 1))
        z.writestr('[Content_Types].xml',
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   '<Default Extension="xml" ContentType="application/xml"/>'
                   '<Override PartName="/xl/workbook.xml" '
                   'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                   '<Override PartName="/xl/styles.xml" '
                   'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
                   f'{overrides}</Types>')
        z.writestr('_rels/.rels',
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
                   'relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        sheet_tags = ''.join(
            f'<sheet name="{escape(s.name)}" sheetId="{i}" r:id="rId{i}"/>' for i, s in enumerate(sheets, start=1))
        names = []
        for i, s in enumerate(sheets):
            ref = s.filter_ref()
            if ref:
                a, b = (re.sub(r'([A-Z]+)(\d+)', r'$\1$\2', x) for x in ref.split(':'))
                quoted = escape(s.name.replace("'", "''"))
                names.append(f'<definedName name="_xlnm._FilterDatabase" localSheetId="{i}" hidden="1">'
                             f"'{quoted}'!{a}:{b}</definedName>")
        defined_names = f'<definedNames>{"".join(names)}</definedNames>' if names else ''
        z.writestr('xl/workbook.xml',
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                   f'<bookViews><workbookView/></bookViews><sheets>{sheet_tags}</sheets>{defined_names}</workbook>')
        rels = ''.join(
            f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
            f'relationships/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1, len(sheets) + 1))
        rels += (f'<Relationship Id="rId{len(sheets) + 1}" Type="http://schemas.openxmlformats.org/'
                 'officeDocument/2006/relationships/styles" Target="styles.xml"/>')
        z.writestr('xl/_rels/workbook.xml.rels',
                   '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                   '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                   f'{rels}</Relationships>')
        z.writestr('xl/styles.xml', STYLES_XML)
        for i, sheet in enumerate(sheets, start=1):
            z.writestr(f'xl/worksheets/sheet{i}.xml', sheet.xml())
    return buf.getvalue()


def usage(old, new):
    if old is None or new is None:
        return None
    return new - old


RESIDENCE_LABELS = {'': 'Chưa đăng ký', 'submitted': 'Đã nộp hồ sơ', 'registered': 'Đã đăng ký'}


def period_label(period):
    y, m = period.split('-')
    return f'{m}/{y}'


def build_workbook(state):
    props = {p['id']: p for p in state.get('properties', [])}
    rooms = {r['id']: r for r in state['rooms']}
    tenants = {t['id']: t for t in state['tenants']}
    invoices = state['invoices']
    invoices_by_id = {inv['id']: inv for inv in invoices}
    # Có từ hai nhà trở lên thì thêm cột "Nhà" vào các sheet.
    multi = len(props) > 1

    def room_code(room_id):
        return rooms[room_id]['code'] if room_id in rooms else ''

    def house_of_room(room_id):
        r = rooms.get(room_id)
        p = props.get(r['property_id']) if r else None
        return p['name'] if p else ''

    def house_of_tx(t):
        if t.get('property_id') in props:
            return props[t['property_id']]['name']
        return house_of_room(t['room_id']) if t['room_id'] else 'Chung'

    def H(values, house):
        return ([house] + values) if multi else values

    def HC(columns):
        return ([('Nhà', 18, 'text')] + columns) if multi else columns

    def tenant_name(tenant_id, fallback=''):
        return tenants[tenant_id]['name'] if tenant_id in tenants else fallback

    def room_sort(room_id):
        r = rooms.get(room_id)
        p = props.get(r['property_id']) if r else None
        return ((p['sort'], p['id']) if p else (0, 0), room_code(room_id))

    # ----- Tổng hợp theo tháng -----
    months = defaultdict(lambda: {'billed': 0, 'collected': 0, 'other_in': 0, 'out': 0})
    for inv in invoices:
        months[inv['period']]['billed'] += inv['total']
    for p in state['payments']:
        months[p['date'][:7]]['collected'] += p['amount']
    for t in state['transactions']:
        months[t['date'][:7]]['other_in' if t['type'] == 'thu' else 'out'] += t['amount']
    summary = Sheet('Tổng hợp', [('Tháng', 12, 'month'), ('Tiền hoá đơn phát sinh', 20, 'money'),
                                 ('Đã thu tiền phòng', 18, 'money'), ('Thu khác', 14, 'money'),
                                 ('Tổng thu', 16, 'money'), ('Tổng chi', 16, 'money'), ('Lợi nhuận', 16, 'money')])
    totals = [0, 0, 0, 0, 0, 0]
    for month in sorted(months):
        m = months[month]
        income = m['collected'] + m['other_in']
        row = [m['billed'], m['collected'], m['other_in'], income, m['out'], income - m['out']]
        totals = [a + b for a, b in zip(totals, row)]
        summary.add([month] + row)
    summary.add(['Tổng cộng'] + totals, bold=True)
    sheets = [summary]

    # ----- So sánh các nhà -----
    if multi:
        per = {pid: {'rooms': 0, 'occupied': 0, 'billed': 0, 'collected': 0, 'other_in': 0, 'out': 0, 'due': 0}
               for pid in props}
        shared = {'other_in': 0, 'out': 0}
        for r in state['rooms']:
            if r['property_id'] in per:
                per[r['property_id']]['rooms'] += 1
                per[r['property_id']]['occupied'] += r['status'] == 'occupied'
        for inv in invoices:
            pid = rooms.get(inv['room_id'], {}).get('property_id')
            if pid in per:
                per[pid]['billed'] += inv['total']
                per[pid]['due'] += max(inv['remaining'], 0)
        for p in state['payments']:
            pid = rooms.get(p['room_id'], {}).get('property_id')
            if pid in per:
                per[pid]['collected'] += p['amount']
        for t in state['transactions']:
            pid = t.get('property_id') or rooms.get(t['room_id'], {}).get('property_id')
            bucket = per[pid] if pid in per else shared
            bucket['other_in' if t['type'] == 'thu' else 'out'] += t['amount']
        cmp_sheet = Sheet('Theo nhà', [('Nhà', 22, 'text'), ('Mã', 8, 'text'), ('Số phòng', 10, 'num'),
                                       ('Đang có khách', 13, 'num'), ('Tiền hoá đơn phát sinh', 20, 'money'),
                                       ('Đã thu tiền phòng', 18, 'money'), ('Thu khác', 14, 'money'),
                                       ('Tổng chi', 16, 'money'), ('Lợi nhuận', 16, 'money'),
                                       ('Còn phải thu', 16, 'money')])
        for pid, p in sorted(props.items(), key=lambda kv: (kv[1]['sort'], kv[0])):
            v = per[pid]
            profit = v['collected'] + v['other_in'] - v['out']
            cmp_sheet.add([p['name'], p['code'], v['rooms'], v['occupied'], v['billed'], v['collected'],
                           v['other_in'], v['out'], profit, v['due']])
        if shared['other_in'] or shared['out']:
            cmp_sheet.add(['Khoản chung', '', None, None, None, None, shared['other_in'], shared['out'],
                           shared['other_in'] - shared['out'], None])
        sheets.append(cmp_sheet)

    # ----- Phòng -----
    room_sheet = Sheet('Phòng', HC([('Mã phòng', 10, 'text'), ('Tên phòng', 14, 'text'), ('Tầng/Khu', 10, 'text'),
                                    ('Diện tích (m²)', 12, 'num'), ('Giá thuê/tháng', 15, 'money'),
                                    ('Trạng thái', 12, 'text'), ('Người thuê hiện tại', 26, 'text'),
                                    ('Công nợ hiện tại', 16, 'money'), ('Ghi chú', 30, 'text')]), filter=True)
    for r in sorted(state['rooms'], key=lambda r: room_sort(r['id'])):
        current = [tenants[i] for i in r['tenant_ids'] if i in tenants]
        debt = sum(max(t['balance'], 0) for t in current)
        room_sheet.add(H([r['code'], r['name'], r['floor'], r['area'], r['rent'],
                          'Đang thuê' if r['status'] == 'occupied' else 'Trống',
                          ', '.join(t['name'] for t in current), debt, r['note']], house_of_room(r['id'])))
    sheets.append(room_sheet)

    # ----- Người thuê -----
    tenant_sheet = Sheet('Người thuê', HC([
        ('Phòng', 8, 'text'), ('Họ và tên', 24, 'text'), ('Số điện thoại', 14, 'text'), ('Email', 22, 'text'),
        ('CCCD/CMND', 15, 'text'), ('Ngày sinh', 12, 'date'), ('Giới tính', 9, 'text'),
        ('Quê quán / Thường trú', 26, 'text'), ('Biển số xe', 14, 'text'),
        ('Số người ở', 10, 'num'), ('Ngày bắt đầu HĐ', 14, 'date'), ('Ngày kết thúc HĐ', 14, 'date'),
        ('Tiền cọc', 13, 'money'), ('Trạng thái', 13, 'text'), ('Ngày trả phòng', 14, 'date'),
        ('Tạm trú', 15, 'text'), ('Hạn tạm trú', 12, 'date'), ('Tổng hoá đơn', 15, 'money'), ('Đã thanh toán', 15, 'money'), ('Công nợ', 13, 'money'),
        ('Ghi chú', 36, 'text')]), filter=True)
    for t in sorted(state['tenants'], key=lambda t: (t['status'] != 'active', room_sort(t['room_id']))):
        tenant_sheet.add(H([room_code(t['room_id']), t['name'], t['phone'], t.get('email') or '', t['id_number'],
                            t['birth_date'], t.get('gender') or '', t['hometown'], t['vehicle'], t['occupants'],
                            t['start_date'], t['end_date'], t['deposit'],
                            'Đang ở' if t['status'] == 'active' else 'Đã trả phòng', t['move_out_date'],
                            RESIDENCE_LABELS.get(t.get('residence_status') or '', ''), t.get('residence_until'),
                            t['billed'], t['paid'], t['balance'], t['note']], house_of_room(t['room_id'])))
    sheets.append(tenant_sheet)

    # ----- Hoá đơn -----
    inv_sheet = Sheet('Hoá đơn', HC([
        ('Kỳ', 9, 'month'), ('Ngày lập', 12, 'date'), ('Phòng', 8, 'text'), ('Người thuê', 22, 'text'),
        ('Điện cũ', 9, 'num'), ('Điện mới', 9, 'num'), ('Điện tiêu thụ (kWh)', 11, 'num'),
        ('Đơn giá điện', 11, 'money'), ('Tiền điện', 12, 'money'), ('Nước cũ', 9, 'num'), ('Nước mới', 9, 'num'),
        ('Nước tiêu thụ (m³)', 11, 'num'), ('Đơn giá nước', 11, 'money'), ('Tiền nước', 12, 'money'),
        ('Tiền phòng', 13, 'money'), ('Phí dịch vụ', 12, 'money'), ('Chi tiết phí', 28, 'text'),
        ('Giảm trừ / Phụ thu', 13, 'money'), ('Làm tròn', 10, 'money'), ('Tổng cộng', 14, 'money'),
        ('Đã thu', 14, 'money'), ('Còn lại', 13, 'money'), ('Trạng thái', 13, 'text'), ('Ghi chú', 34, 'text')]), filter=True)
    for inv in sorted(invoices, key=lambda i: (i['period'], room_sort(i['room_id']), i['id'])):
        fee_detail = ', '.join(f"{f['name']} {f['amount']:,}".replace(',', '.') for f in inv['fees'])
        # Bỏ phần trùng (dữ liệu nhập từ Excel hay có ghi chú tiền phòng giống hệt ghi chú hoá đơn).
        note = '; '.join(dict.fromkeys(x for x in (inv['rent_note'], inv['adjust_note'], inv['note']) if x))
        inv_sheet.add(H([inv['period'], inv['issue_date'], room_code(inv['room_id']),
                         tenant_name(inv['tenant_id'], inv['tenant_name']),
                         inv['elec_old'], inv['elec_new'], usage(inv['elec_old'], inv['elec_new']), inv['elec_price'],
                         inv['elec_amount'], inv['water_old'], inv['water_new'],
                         usage(inv['water_old'], inv['water_new']), inv['water_price'], inv['water_amount'],
                         inv['rent'], inv['fees_amount'], fee_detail, inv['adjust'] or None, inv['rounding'] or None,
                         inv['total'], inv['paid'], inv['remaining'], STATUS_LABEL.get(inv['status'], ''), note],
                        house_of_room(inv['room_id'])))
    sheets.append(inv_sheet)

    # ----- Thanh toán -----
    pay_sheet = Sheet('Thanh toán', HC([('Ngày', 12, 'date'), ('Phòng', 8, 'text'), ('Người thuê', 24, 'text'),
                                        ('Kỳ hoá đơn', 11, 'month'), ('Số tiền', 14, 'money'),
                                        ('Hình thức', 14, 'text'), ('Ghi chú', 36, 'text')]), filter=True)
    for p in sorted(state['payments'], key=lambda p: (p['date'], p['id'])):
        inv = invoices_by_id.get(p['invoice_id'])
        pay_sheet.add(H([p['date'], room_code(p['room_id']), tenant_name(p['tenant_id']),
                         inv['period'] if inv else '', p['amount'], p['method'], p['note']],
                        house_of_room(p['room_id'])))
    sheets.append(pay_sheet)

    # ----- Thu chi (gồm cả tiền phòng đã thu) -----
    ledger = Sheet('Thu chi', HC([('Ngày', 12, 'date'), ('Loại', 7, 'text'), ('Danh mục', 16, 'text'),
                                  ('Nội dung', 40, 'text'), ('Phòng', 8, 'text'), ('Số tiền', 14, 'money'),
                                  ('Ghi chú', 30, 'text'), ('Nguồn', 14, 'text')]), filter=True)
    entries = []
    for t in state['transactions']:
        entries.append((t['date'], 0, t['id'], H(['Thu' if t['type'] == 'thu' else 'Chi', t['category'],
                                                   t['content'], room_code(t['room_id']), t['amount'], t['note'],
                                                   'Sổ thu chi'], house_of_tx(t))))
    for p in state['payments']:
        inv = invoices_by_id.get(p['invoice_id'])
        content = f'Thu tiền phòng {room_code(p["room_id"])}'
        if inv:
            content += f' - tháng {period_label(inv["period"])}'
        if p['method']:
            content += f' ({p["method"]})'
        entries.append((p['date'], 1, p['id'], H(['Thu', 'Tiền phòng', content, room_code(p['room_id']),
                                                   p['amount'], p['note'], 'Hoá đơn'], house_of_room(p['room_id']))))
    for date, _, _, values in sorted(entries, key=lambda e: (e[0], e[1], e[2])):
        ledger.add([values[0], date] + values[1:] if multi else [date] + values)
    sheets.append(ledger)

    # ----- Cài đặt -----
    cfg = Sheet('Cài đặt', [('Thông số', 34, 'text'), ('Giá trị', 40, 'text')])
    for i, (pid, p) in enumerate(sorted(props.items(), key=lambda kv: (kv[1]['sort'], kv[0]))):
        st = p['settings']
        prices, bank = st['prices'], st['bank']
        if i:
            cfg.add(['', ''])
        cfg.add(['Tên nhà trọ', p['name']], bold=multi)
        if multi:
            cfg.add(['Mã nhà', p['code']])
        cfg.add(['Địa chỉ', ', '.join(str(p.get(k) or '').strip() for k in ('address', 'ward', 'province')
                                      if str(p.get(k) or '').strip())])
        cfg.add(['Số điện thoại', p['phone']])
        cfg.add(['Đơn giá điện (đ/kWh)', f"{prices.get('electricity', 0):,}".replace(',', '.')])
        cfg.add(['Đơn giá nước (đ/m³)', f"{prices.get('water', 0):,}".replace(',', '.')])
        for sv in st.get('services', []):
            unit = 'người' if sv.get('per') == 'person' else 'phòng'
            cfg.add([f"Phí {sv['name']} (đ/{unit}/tháng)", f"{sv.get('price', 0):,}".replace(',', '.')])
        cfg.add(['Ngân hàng', bank.get('bank_name')])
        cfg.add(['Số tài khoản', bank.get('account')])
        cfg.add(['Chủ tài khoản', bank.get('holder')])
    cfg.add(['Ngày xuất file', datetime.datetime.now().strftime('%d/%m/%Y %H:%M')])
    sheets.append(cfg)

    return write_xlsx(sheets)
