"""Tạo các sheet Excel bằng bản Python (app/xlsx_export.py) để so với bản JS.

    python3 xlsx_dump.py HẠT_GIỐNG RA.json [MÃ_NHÀ_LỌC]
"""
import json
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'app'))
sys.path.insert(0, str(HERE))

import xlsx_export  # noqa: E402
from db import Database  # noqa: E402
from logic import compute_state  # noqa: E402
import server  # noqa: E402
import state_dump  # noqa: E402

seed, out = int(sys.argv[1]), sys.argv[2]
only = int(sys.argv[3]) if len(sys.argv) > 3 else None
with tempfile.TemporaryDirectory() as tmp:
    path = Path(tmp) / 'x.db'
    state_dump.make_random(path, seed)
    d = Database(str(path))
    # Thêm vài chi tiết để thử: cài đặt riêng, ký tự lạ.
    d.x("UPDATE properties SET settings = ?, address = 'Số 1 <A&B>' WHERE id = 1",
        (json.dumps({'bank': {'bank_name': 'VCB', 'account': '0123', 'holder': 'A'},
                     'services': [{'id': 'x', 'name': 'Gửi xe', 'price': 150000, 'per': 'person'}]}),))
    d.x("UPDATE rooms SET area = 12.5, note = 'Ghi chú\x01 có ký tự lạ' WHERE id = 1")
    d.x("UPDATE tenants SET birth_date = '2000-02-30', start_date = '2026-01-15' WHERE id = 1")
    d.conn.commit()
    state = compute_state(d)
    state['settings'] = d.get_settings()
    state['properties'] = d.properties()
    if only:
        server.APP.db = d
        state = server.filter_state(state, {only})
    captured = {}
    xlsx_export.write_xlsx = lambda sheets: captured.setdefault('sheets', sheets) and b''
    xlsx_export.build_workbook(state)
    Path(out).write_text(json.dumps({'state': state, 'sheets': [{'name': s.name, 'xml': s.xml()} for s in captured['sheets']]},
                                    ensure_ascii=False))
