#!/bin/bash
# Chạy app trên máy với trình giả lập Firebase (không đụng dữ liệu thật):
# Firestore 8080, đăng nhập 9099, trang web http://127.0.0.1:5055. Nạp dữ liệu giả rồi giữ chạy.
cd "$(dirname "$0")/.."
T="$HOME/.local/nhatro-tools"
export JAVA_HOME="$T/java/Contents/Home"
export PATH="$T/node/bin:$JAVA_HOME/bin:/usr/bin:/bin:/usr/sbin:/sbin" NO_UPDATE_NOTIFIER=1
(
  for i in $(seq 1 60); do curl -s http://127.0.0.1:8080 >/dev/null && break; sleep 1; done
  node scripts/seed-emulator.mjs "${SEED:-3}"
) &
exec npx firebase emulators:start --only firestore,auth,hosting --project demo-nhatro
