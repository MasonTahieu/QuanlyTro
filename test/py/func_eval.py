"""Chạy từng hàm của app/logic.py với danh sách đầu vào (JSON), in kết quả hoặc lỗi, để so với bản JS.

    python3 func_eval.py VAO.json RA.json
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'app'))
import logic  # noqa: E402

FUNCS = {
    'text': lambda a: logic.text(*a),
    'integer': lambda a: logic.integer(a[0], a[1], **a[2]),
    'real': lambda a: logic.real(a[0], a[1], **a[2]),
    'date_str': lambda a: logic.date_str(a[0], a[1], **a[2]),
    'period_str': lambda a: logic.period_str(*a),
    'fmt_num': lambda a: logic.fmt_num(*a),
    'fmt_money': lambda a: logic.fmt_money(*a),
    'apply_rounding': lambda a: logic.apply_rounding(*a),
    'calc_invoice': lambda a: logic.calc_invoice(*a),
    'normalize_fees': lambda a: logic.normalize_fees(*a),
    'check_readings': lambda a: logic.check_readings(*a),
}

cases = json.loads(Path(sys.argv[1]).read_text())
out = []
for name, args in cases:
    try:
        out.append({'ok': FUNCS[name](args)})
    except logic.ApiError as e:
        out.append({'err': [e.status, e.message]})
Path(sys.argv[2]).write_text(json.dumps(out, ensure_ascii=False))
