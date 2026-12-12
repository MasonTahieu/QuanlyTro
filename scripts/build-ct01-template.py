#!/usr/bin/env python3
"""Tạo mẫu tờ khai CT01 cho app từ file Word chính thức của Thông tư 116/2026/TT-BCA.

    python3 scripts/build-ct01-template.py [scripts/mau-goc/TT-116-2026-BCA-cong-bao-435.docx]

Nguồn: Công báo Chính phủ số 435 (congbao.chinhphu.vn), file "2026_435_116/2026/TT-BCA.docx".

Script cắt nguyên phần "Mẫu CT01" (từ dòng "Mẫu CT01 ban hành kèm theo..." đến hết chú thích (8)),
giữ nguyên chữ, bảng, định dạng, khổ giấy và lề của mẫu gốc. Chỉ bỏ những thứ của Công báo:
đầu trang, chân trang, số trang, thuộc tính tài liệu. Sau đó đánh dấu các chỗ trống để app điền:

  ⟦S|tên|kiểu⟧...các run gốc...⟦/S⟧  dòng chấm gõ sẵn. Không có thông tin thì giữ nguyên run gốc.
  ⟦I|tên|kiểu⟧                       chỗ chèn chữ (trước tab có chấm dẫn, trong ô trống của bảng).
                                    Không có thông tin thì bỏ đi, không để lại gì.
  ⟦L|tên⟧...đoạn...⟦/L⟧              dòng chấm để viết tiếp: bỏ khi đã điền "tên" (chữ chiếm chỗ).

Kết quả: app/static/js/forms/ct01-template.js. Khi mẫu đổi (thông tư mới), thay file nguồn rồi chạy
lại; script dừng với thông báo lỗi nếu không tìm thấy đúng các dòng cần đánh dấu.
"""
import json
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'scripts/mau-goc/TT-116-2026-BCA-cong-bao-435.docx'
OUT = ROOT / 'app/static/js/forms/ct01-template.js'

KEEP_PARTS = ['word/styles.xml', 'word/settings.xml', 'word/numbering.xml', 'word/theme/theme1.xml',
              'word/fontTable.xml', 'word/footnotes.xml', 'word/endnotes.xml', 'word/webSettings.xml']


def fail(msg):
    sys.exit(f'Lỗi: {msg}')


src = zipfile.ZipFile(SRC)
names = {n.replace('\\', '/'): n for n in src.namelist()}


def read(name):
    return src.read(names[name]).decode('utf-8')


# ---------------------------------------------------------------- tách phần tử cấp 1 của body
def split_blocks(body):
    """Các phần tử con cấp 1 của <w:body> (đoạn, bảng, sectPr...), giữ nguyên chuỗi XML."""
    out, i = [], 0
    open_tag = re.compile(r'<(w:[A-Za-z]+)\b[^>]*?(/?)>')
    while True:
        m = open_tag.search(body, i)
        if not m:
            break
        name, start = m.group(1), m.start()
        if m.group(2) == '/':
            out.append(body[start:m.end()])
            i = m.end()
            continue
        depth, end = 0, None
        for mm in re.finditer(r'<(/?)' + name + r'\b[^>]*?(/?)>', body[start:]):
            if mm.group(2) == '/':
                continue
            depth += -1 if mm.group(1) else 1
            if depth == 0:
                end = start + mm.end()
                break
        out.append(body[start:end])
        i = end
    return out


def text_of(xml):
    return ''.join(re.findall(r'<w:t(?: [^>]*)?>([^<]*)</w:t>', xml))


def nfc(s):
    # File gốc lưu vài dòng ở dạng chữ và dấu tách rời (NFD): so sánh theo dạng chuẩn NFC.
    return unicodedata.normalize('NFC', s)


doc = read('word/document.xml')
b0 = doc.index('<w:body>') + len('<w:body>')
b1 = doc.rindex('</w:body>')
blocks = split_blocks(doc[b0:b1])
try:
    start = next(i for i, e in enumerate(blocks) if 'Mẫu CT01 ban hành' in nfc(text_of(e)))
    end = next(i for i, e in enumerate(blocks) if i > start and 'Mẫu CT02 ban hành' in nfc(text_of(e)))
except StopIteration:
    fail('không tìm thấy phần "Mẫu CT01" trong file nguồn.')
sect = next((m.group(0) for e in blocks[start:] for m in [re.search(r'<w:sectPr\b.*?</w:sectPr>', e, re.S)] if m), None)
if not sect:
    fail('không tìm thấy khổ giấy (sectPr) của mẫu.')
# Bỏ đầu trang, chân trang, số trang của Công báo; giữ khổ giấy, lề.
sect = re.sub(r'<w:(headerReference|footerReference)\b[^>]*/>|<w:titlePg\s*/>|<w:pgNumType\b[^>]*/>', '', sect)
ct01 = [re.sub(r'<w:sectPr\b.*?</w:sectPr>', '', e, flags=re.S) for e in blocks[start:end]]
# Bỏ mã nhận dạng đoạn và dấu trang (bookmark) để ghép nhiều tờ khai trong một file không bị trùng.
ct01 = [re.sub(r' w14:(paraId|textId)="[^"]*"', '', e) for e in ct01]
ct01 = [re.sub(r'<w:bookmark(Start|End)\b[^>]*/>', '', e) for e in ct01]
# Công báo ngắt trang trước mỗi mẫu: bỏ (app tự ngắt trang giữa các tờ khai).
ct01 = [re.sub(r'<w:lastRenderedPageBreak\s*/>', '', e) for e in ct01]
ct01[0] = re.sub(r'<w:r\b[^>]*>(?:<w:rPr>.*?</w:rPr>)?<w:br w:type="page"\s*/></w:r>', '', ct01[0], count=1, flags=re.S)
if 'w:type="page"' in ct01[0]:
    fail('không bỏ được dấu ngắt trang ở đầu mẫu.')
ORIGINAL_TEXT = [text_of(e) for e in ct01]

# ---------------------------------------------------------------- đánh dấu chỗ trống
RUN = re.compile(r'<w:r\b[^>]*>.*?</w:r>', re.S)


def runs_of(xml):
    return list(RUN.finditer(xml))


def run_text(r):
    return nfc(text_of(r.group(0)))


def has_tab(r):
    return re.search(r'<w:tab\s*/>', r.group(0)) is not None


def paragraphs(xml):
    return list(re.finditer(r'<w:p\b[^>]*>.*?</w:p>', xml, re.S))


def mark_runs(par, first, last, key, mode, expect=None):
    """Bao các run first..last (tính cả hai) của một đoạn bằng dấu ⟦S⟧."""
    rs = runs_of(par)
    got = ''.join(run_text(r) for r in rs[first:last + 1])
    if expect is not None and got != expect:
        fail(f'chỗ "{key}": mong đợi {expect!r}, thấy {got!r}.')
    if not re.fullmatch(r'[.\s,/a-zA-Zàáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]*', got):
        fail(f'chỗ "{key}" không phải dòng chấm: {got!r}.')
    s, e = rs[first].start(), rs[last].end()
    return par[:s] + f'⟦S|{key}|{mode}⟧' + par[s:e] + '⟦/S⟧' + par[e:]


def insert_before_tab(par, key, mode='sp', which=0):
    """Chèn ⟦I⟧ ngay trước run tab có chấm dẫn thứ `which` (đếm từ 0; -1 là tab cuối)."""
    tabs = [r for r in runs_of(par) if has_tab(r)]
    if not tabs:
        fail(f'chỗ "{key}": không thấy tab chấm dẫn.')
    pos = tabs[which].start()
    return par[:pos] + f'⟦I|{key}|{mode}⟧' + par[pos:]


def insert_in_empty(par, key, mode, center=False):
    """Chèn ⟦I⟧ vào một đoạn trống (ô bảng). center: căn giữa ô (chỉ đổi khi có chữ)."""
    if runs_of(par):
        fail(f'chỗ "{key}": ô không trống.')
    if center:
        if '</w:pPr>' in par:
            par = re.sub(r'(<w:pPr>)', r'\1<w:jc w:val="center"/>', par, count=1) if '<w:jc ' not in par else par
        else:
            par = re.sub(r'(<w:p\b[^>]*>)', r'\1<w:pPr><w:jc w:val="center"/></w:pPr>', par, count=1)
    pos = par.rindex('</w:p>')
    return par[:pos] + f'⟦I|{key}|{mode}⟧' + par[pos:]


def edit_par(block, index, fn):
    ps = paragraphs(block)
    p = ps[index]
    return block[:p.start()] + fn(p.group(0)) + block[p.end():]


def cells(table):
    return list(re.finditer(r'<w:tc>.*?</w:tc>', table, re.S))


def edit_cell(table, ci, fn, row=0):
    rows = list(re.finditer(r'<w:tr\b[^>]*>.*?</w:tr>', table, re.S))
    r = rows[row]
    cs = cells(r.group(0))
    c = cs[ci]
    new_row = r.group(0)[:c.start()] + fn(c.group(0)) + r.group(0)[c.end():]
    return table[:r.start()] + new_row + table[r.end():]


def find(label):
    for i, e in enumerate(ct01):
        if label in nfc(text_of(e)):
            return i
    fail(f'không thấy dòng "{label}".')


def par_fn(fn):
    return lambda cell: edit_par(cell, 0, fn)


# Kính gửi (1): dòng chấm cuối.
i = find('Kính gửi')
rs = runs_of(ct01[i])
ct01[i] = mark_runs(ct01[i], len(rs) - 1, len(rs) - 1, 'kinh_gui', 'after')
# 1. Họ, chữ đệm và tên khai sinh: [tab chấm]
i = find('1. Họ, chữ đệm và tên')
ct01[i] = insert_before_tab(ct01[i], 'ho_ten')
# 2. Ngày, tháng, năm sinh: ngày / tháng / năm; 3. Giới tính: [tab chấm]
i = find('2. Ngày, tháng, năm sinh')
p = ct01[i]
texts = [run_text(r) for r in runs_of(p)]
try:
    slash1 = texts.index('/')
    slash2 = next(k for k, t in enumerate(texts) if k > slash1 and t.startswith('./'))
    gender = next(k for k, t in enumerate(texts) if t.startswith('3. Giới tính'))
except (ValueError, StopIteration):
    fail(f'dòng ngày sinh khác mẫu: {texts!r}.')
p = mark_runs(p, slash2 + 1, gender - 1, 'ns_nam', 'center')   # đánh dấu từ phải sang trái để vị trí run không đổi
p = mark_runs(p, slash1 + 1, slash2 - 1, 'ns_thang', 'center')
p = mark_runs(p, 1, slash1 - 1, 'ns_ngay', 'center')
ct01[i] = insert_before_tab(p, 'gioi_tinh', which=-1)
# 4. và 9. Số định danh cá nhân: 12 ô.
for label, key in (('4. Số định danh cá nhân', 'dd'), ('9. Số định danh cá nhân của chủ hộ', 'cd')):
    i = find(label)
    if not ct01[i].startswith('<w:tbl>') or len(cells(ct01[i])) != 13:
        fail(f'bảng "{label}" không phải 1 ô chữ + 12 ô số.')
    for k in range(1, 13):
        ct01[i] = edit_cell(ct01[i], k, par_fn(lambda par, k=k, key=key: insert_in_empty(par, f'{key}_{k}', 'box', center=True)))
# 5. Số điện thoại liên hệ: [tab] ... 6. Email: [tab]
i = find('Số điện thoại')
ct01[i] = insert_before_tab(ct01[i], 'email', which=-1)
ct01[i] = insert_before_tab(ct01[i], 'sdt', which=0)
# 7. Họ, chữ đệm và tên chủ hộ: ..... 8. Mối quan hệ với chủ hộ: .....
i = find('7. Họ, chữ đệm và tên chủ hộ')
texts = [run_text(r) for r in runs_of(ct01[i])]
dots = [k for k, t in enumerate(texts) if re.fullmatch(r'\.{5,}', t)]
if len(dots) != 2:
    fail(f'dòng chủ hộ khác mẫu: {texts!r}.')
ct01[i] = mark_runs(ct01[i], dots[1], dots[1], 'quan_he', 'after')
ct01[i] = mark_runs(ct01[i], dots[0], dots[0], 'chu_ho', 'after')
# 10. Nội dung đề nghị: [tab chấm] (chữ dài tự xuống dòng)
i = find('10. Nội dung đề nghị')
ct01[i] = insert_before_tab(ct01[i], 'noi_dung')
# Dòng chấm thứ hai của mục 10 để viết tiếp: khi đã điền, nội dung tự xuống dòng chiếm chỗ dòng này.
nxt = ct01[i + 1]
if text_of(nxt).strip() or not runs_of(nxt) or not all(has_tab(r) for r in runs_of(nxt)):
    fail('sau mục 10 không phải dòng chấm để viết tiếp.')
ct01[i + 1] = f'⟦L|noi_dung⟧{nxt}⟦/L⟧'
# 11. Bảng thành viên: 9 dòng trống x 6 cột.
i = find('Họ, chữ đệm và tên Ngày')
rows = re.findall(r'<w:tr\b[^>]*>.*?</w:tr>', ct01[i], re.S)
if len(rows) != 10 or len(cells(rows[1])) != 6:
    fail('bảng thành viên không phải 1 dòng tiêu đề + 9 dòng x 6 cột.')
for r in range(1, 10):
    for c in range(6):
        ct01[i] = edit_cell(ct01[i], c, par_fn(lambda par, r=r, c=c: insert_in_empty(par, f'tv{r}_{c}', 'cell', center=c in (0, 2, 3))), row=r)
# Ô ký: dòng "....., ngày ... tháng ... năm ..." của 4 ô; dòng (8) dưới ô (5), (6).
i = find('NGƯỜI KÊ KHAI')
table = ct01[i]
if len(cells(table)) != 4:
    fail('bảng ký không có 4 ô.')
for ci, key in enumerate(('ky_chu_ho', 'ky_so_huu', 'ky_giam_ho', 'ky_ke_khai')):
    def mark_date(cell, key=key):
        def fn(par):
            n = len(runs_of(par))
            if not re.search(r'ngày.*tháng.*năm', nfc(text_of(par))):
                fail(f'ô ký "{key}" không có dòng ngày tháng.')
            return mark_runs(par, 0, n - 1, key, 'replace')
        return edit_par(cell, 0, fn)
    table = edit_cell(table, ci, mark_date)
for ci, prefix in ((1, 'so_huu'), (2, 'giam_ho')):
    def mark8(cell, prefix=prefix):
        ps = paragraphs(cell)
        idx_name = next(k for k, p in enumerate(ps) if 'Họ và tên' in nfc(text_of(p.group(0))))
        idx_id = next(k for k, p in enumerate(ps) if 'Số định danh cá nhân' in nfc(text_of(p.group(0))))
        for idx, key in ((idx_id, f'{prefix}_dinh_danh'), (idx_name, f'{prefix}_ten')):
            def fn(par, key=key):
                rs = runs_of(par)
                k = next(j for j, r in enumerate(rs) if re.fullmatch(r'\.{5,}', run_text(r)))
                # Nhãn đã có khoảng trắng ("(8) Họ và tên: ") thì điền ngay sau, không thêm.
                before = ''.join(run_text(r) for r in rs[:k])
                return mark_runs(par, k, k, key, 'after-nosp' if before.endswith(' ') else 'after')
            cell = edit_par(cell, idx, fn)
        return cell
    table = edit_cell(table, ci, mark8)
ct01[i] = table

# Kiểm tra: bỏ dấu đi thì chữ phải giống hệt mẫu gốc.
def strip_marks(xml):
    xml = re.sub(r'⟦L\|[^⟧]*⟧|⟦/L⟧', '', xml)
    xml = re.sub(r'⟦I\|[^⟧]*⟧', '', xml)
    return re.sub(r'⟦S\|[^⟧]*⟧|⟦/S⟧', '', xml)


for k, e in enumerate(ct01):
    if text_of(strip_marks(e)) != ORIGINAL_TEXT[k]:
        fail(f'phần tử {k} bị đổi chữ sau khi đánh dấu.')

# ---------------------------------------------------------------- các phần khác của file Word
rels = read('word/_rels/document.xml.rels')
keep_targets = {p.split('/', 1)[1] for p in KEEP_PARTS}
rels = re.sub(r'<Relationship\b[^>]*Target="([^"]+)"[^>]*/>',
              lambda m: m.group(0) if m.group(1) in keep_targets else '', rels)
used_ids = set(re.findall(r'r:id="([^"]+)"', ''.join(ct01) + sect))
missing = used_ids - set(re.findall(r'Id="([^"]+)"', rels))
if missing:
    fail(f'mẫu dùng tài nguyên không giữ lại: {missing}.')
ctypes = read('[Content_Types].xml')
ctypes = re.sub(r'<Override PartName="/([^"]+)"[^>]*/>',
                lambda m: m.group(0) if m.group(1) == 'word/document.xml' or m.group(1) in KEEP_PARTS else '', ctypes)
root_rels = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
             '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
             '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"'
             ' Target="word/document.xml"/></Relationships>')
document = doc[:b0] + '⟦BODY⟧' + sect + doc[b1:]

files = [['[Content_Types].xml', ctypes], ['_rels/.rels', root_rels], ['word/document.xml', document],
         ['word/_rels/document.xml.rels', rels]] + [[p, read(p)] for p in KEEP_PARTS]

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(
    '// TỰ SINH bởi scripts/build-ct01-template.py, đừng sửa tay.\n'
    '// Mẫu CT01 (Tờ khai thay đổi thông tin cư trú) cắt nguyên văn từ file Word của Thông tư 116/2026/TT-BCA\n'
    '// trên Công báo Chính phủ số 435. ⟦S|…⟧ / ⟦I|…⟧ đánh dấu chỗ trống để điền (xem ct01-fill.js).\n'
    f'export const CT01_SOURCE = {json.dumps("Mẫu CT01 ban hành kèm theo Thông tư số 116/2026/TT-BCA ngày 29/6/2026 của Bộ trưởng Bộ Công an (Công báo số 435)", ensure_ascii=False)};\n'
    f'export const CT01_BODY = {json.dumps(ct01, ensure_ascii=False)};\n'
    f'export const CT01_TEXT = {json.dumps(ORIGINAL_TEXT, ensure_ascii=False)};\n'
    f'export const CT01_FILES = {json.dumps(files, ensure_ascii=False)};\n',
    encoding='utf-8')
marks = re.findall(r'⟦([SI])\|([^|]+)\|', ''.join(ct01))
print(f'Đã tạo {OUT.relative_to(ROOT)}: {len(ct01)} phần tử, {len(marks)} chỗ điền, {OUT.stat().st_size // 1024} KB.')
