#!/bin/bash
# Bấm đúp vào file này để mở App Quản Lý Nhà Trọ.
# Cửa sổ Terminal hiện ra là phần "máy chủ" của app: giữ nó mở trong khi dùng,
# đóng cửa sổ này là tắt app. Dữ liệu vẫn được lưu an toàn trong thư mục "data".

cd "$(dirname "$0")" || exit 1

PY=""
for c in python3 \
         /Library/Frameworks/Python.framework/Versions/Current/bin/python3 \
         /opt/homebrew/bin/python3 \
         /usr/local/bin/python3 \
         /usr/bin/python3; do
  if command -v "$c" >/dev/null 2>&1; then PY="$c"; break; fi
done

if [ -z "$PY" ]; then
  echo "Không tìm thấy Python 3 trên máy này."
  echo "Hãy cài Python tại https://www.python.org/downloads/ rồi bấm đúp lại file này."
  read -r -p "Bấm Enter để đóng cửa sổ..."
  exit 1
fi

"$PY" app/server.py "$@"
status=$?
if [ "$status" -eq 3 ]; then
  # Bản app cũ còn đang chạy: lời nhắn đã in ở trên.
  echo
  read -r -p "Bấm Enter để đóng cửa sổ..."
elif [ "$status" -ne 0 ]; then
  echo
  echo "App đã dừng vì gặp lỗi (mã $status). Chụp màn hình cửa sổ này nếu cần nhờ hỗ trợ."
  read -r -p "Bấm Enter để đóng cửa sổ..."
fi
