# Kế hoạch chuyển app sang Firebase (gói Spark miễn phí)

Lập ngày 11/12/2026. Trạng thái: chờ duyệt.

## Mục tiêu

- App chạy trên mạng: mở được từ điện thoại hay máy tính bất kỳ, không cần máy tính ở nhà bật.
- Miễn phí, không gắn thẻ: chỉ dùng ba dịch vụ của gói Spark là Firebase Hosting, Cloud Firestore và Firebase Authentication.
- Giữ nguyên giao diện và cách tính tiền hiện tại.

## Quyết định chính

1. **Không còn máy chủ Python.** Phần Python (server.py, logic.py, db.py) được viết lại bằng JavaScript và chạy ngay trong trình duyệt.
   - Giao diện vẫn gọi `api.get/post/put/del('/api/...')` như cũ.
   - `api.js` chuyển các lời gọi đó tới các hàm JS ghi vào Firestore, dùng một bảng đường dẫn giữ nguyên tên. Nhờ vậy các màn hình gần như không phải sửa.
2. **Luật bảo mật Firestore (`firestore.rules`) thay server làm phân quyền.**
   - Quyền giữ đúng như server hiện tại:
     - thao tác nào đang là `owner_only` thì chỉ chủ nhà làm được;
     - các thao tác còn lại thì người quản lý làm được trong nhà được giao;
     - khoản thu và khoản thu chi chỉ sửa được khi do chính mình ghi.
   - Người chưa được thêm vào app thì không đọc được gì.
3. **Đăng nhập bằng tài khoản Google** (Firebase Authentication).
   - Danh sách người dùng nằm ở `members/{email}` với các trường role (owner hoặc manager), id (số), property_ids, name, active.
   - Có thể có hơn một chủ nhà, để dự phòng khi mất tài khoản.
   - Bỏ mã PIN, tên đăng nhập, mật khẩu, phiên đăng nhập và giới hạn số lần nhập sai.
4. **Mỗi bảng SQLite thành một collection, mỗi dòng thành một tài liệu.** Thêm `property_id` vào mọi tài liệu, để luật kiểm tra được và để người quản lý chỉ truy vấn nhà của mình.
5. **Tiết kiệm lượt đọc** (hạn mức 50.000 lượt mỗi ngày).
   - Bật bộ nhớ đệm offline của Firestore (IndexedDB, không giới hạn dung lượng).
   - Mỗi tài liệu có `updated_at` lấy theo giờ máy chủ.
   - Khi mở app: lấy dữ liệu từ bộ nhớ đệm, rồi chỉ truy vấn những tài liệu có `updated_at` mới hơn lần đồng bộ trước.
   - Xoá chỉ là đánh dấu `deleted: true`, không xoá hẳn, để các máy khác cũng biết mà bỏ.
   - Máy mới, hoặc máy đã bị xoá dữ liệu trình duyệt, thì tải lại toàn bộ. Việc này hiếm.
   - Ước tính:
     - Dữ liệu thật hiện có 158 bản ghi cho 1 nhà sau 6 tháng, khoảng 25 bản ghi/nhà/tháng. 5 nhà × 2 năm sẽ vào khoảng 3.000 bản ghi.
     - Nếu tải hết mỗi lần mở app thì tốn 3.000 lượt đọc mỗi lần, tức chỉ khoảng 16 lần mở mỗi ngày.
     - Đồng bộ phần thay đổi thì mỗi lần mở chỉ tốn khoảng 10–50 lượt.
   - Không chỉ dựa vào listener được: nếu listener mất kết nối quá 30 phút, Firestore tính tiền như một truy vấn mới.
6. **Mã định danh vẫn là số như hiện tại**, vì giao diện đang so sánh id dạng số.
   - Mã mới = thời điểm tạo (mili giây) × 1000 + số ngẫu nhiên 0–999. Số này nhỏ hơn 2^53 và tạo được cả khi mất mạng.
   - ID của tài liệu Firestore là chuỗi của số đó.
   - Bản ghi cũ giữ nguyên mã. `created_by` và `handovers.user_id` vẫn là mã số người dùng; chủ nhà vẫn là null như hiện tại.
7. **Chỉ số điện nước** lưu ở `readings/{room_id}_{period}`.
   - Ghi được cả khi mất mạng; Firestore tự gửi lên khi có mạng trở lại. Cách này thay cho cơ chế tự thử lại hiện tại.
   - Lập hoá đơn dùng transaction để chặn lập trùng hoá đơn cho cùng phòng và tháng. Transaction cần có mạng.
8. **Thời gian:** ngày tháng nghiệp vụ lấy theo giờ trình duyệt (máy ở Việt Nam); `created_at` và `updated_at` lấy theo giờ máy chủ Firestore.
9. **Không thêm bước build.**
   - Firebase JS SDK dạng ES module được nạp từ CDN chính thức `www.gstatic.com`, và CDN này được cho phép trong CSP (cấu hình ở `firebase.json`).
   - App chạy ở `https://<project>.firebaseapp.com`, cùng miền với authDomain, để đăng nhập Google không lỗi trên Safari của iPhone.
10. **Kiểm tra phiên bản:** dùng file `version.json` (không cho trình duyệt lưu đệm) thay cho `/api/ping`. Giữ nguyên thông báo "Cần mở lại app".

## Ánh xạ dữ liệu

| SQLite | Firestore | Ghi chú |
|---|---|---|
| properties | properties/{id} | settings giữ dạng map |
| rooms | rooms/{id} | đã có property_id |
| tenants | tenants/{id} | thêm property_id |
| invoices | invoices/{id} | thêm property_id; fees là mảng |
| payments | payments/{id} | thêm property_id |
| transactions | transactions/{id} | property_id null = khoản chung, chỉ chủ nhà ghi |
| readings | readings/{room_id}_{period} | thêm property_id |
| handovers | handovers/{id} | |
| users | members/{email} | giữ mã số id; bỏ mật khẩu |
| activity | activity/{id} | chỉ thêm, không sửa hay xoá; bỏ IP; tải từng trang khi mở màn Nhật ký |
| settings | config/settings | categories, alerts; bỏ phần remote |
| (mới) | config/people | `{list: {mã: {name, property_ids, active}}}`: người quản lý không đọc được `members` của người khác nên dùng bản này để hiện "người thu"; app tự ghi khi thêm, sửa, xoá người dùng hoặc xoá nhà |
| (mới) | config/summary | `{property_count}`: số nhà, để người quản lý ghi mã phòng kèm mã nhà như app cũ; app tự ghi khi thêm, xoá nhà |
| meta, sessions | bỏ | |

## Những gì bỏ hoặc đổi

- **Bỏ:**
  - mã PIN chủ nhà, tài khoản và mật khẩu người quản lý;
  - chế độ máy chủ, cài đặt truy cập từ điện thoại (`/api/remote`, `/api/network`), nút tắt app;
  - tự sao lưu ra file .db mỗi ngày;
  - nhập từ Excel trong app;
  - ghi IP trong nhật ký.
- **Đổi:**
  - Sao lưu: chủ nhà tải về một file JSON chứa toàn bộ dữ liệu; app nhắc khi lâu chưa tải.
  - Khôi phục: chủ nhà tải file JSON lên, có bước xác nhận.
  - Xuất Excel: viết lại bằng JS, tự tạo file .xlsx, không dùng thư viện ngoài.
- **Nhập Excel:** giữ code Python để dùng một lần khi cần (Excel → SQLite → JSON → Firebase).

## Kiểm thử

- **So sánh chéo:** chạy compute_state bản Python và bản JS trên cùng dữ liệu (bản sao dữ liệu thật và dữ liệu thử). Kết quả phải trùng từng đồng.
- **Viết lại các kịch bản kiểm thử cũ:** api_test (87), acct_test (127), readings_test (31) thành bài kiểm tra JS chạy trên Firebase Emulator, dùng dữ liệu giả, không đụng dữ liệu thật.
- **Kiểm thử luật cho từng vai:**
  - người lạ;
  - người quản lý nhà A đọc hay ghi vào nhà B;
  - người quản lý sửa khoản do người khác ghi;
  - chủ nhà.
- **Thử trên điện thoại thật:** ghi điện nước khi tắt mạng, rồi bật mạng lại.

## Các giai đoạn

### 0. Chuẩn bị
- **Bạn:**
  - tạo dự án Firebase: gói Spark, tắt Google Analytics, không gắn tài khoản thanh toán;
  - bật Firestore ở vùng asia-southeast1 (Singapore; sau này không đổi được);
  - bật đăng nhập Google.
  - Mình mở sẵn trang trong Chrome; bạn tự bấm đồng ý điều khoản.
- **Mình:** tải và cài vào thư mục người dùng (không cần quyền quản trị):
  - Node.js (từ nodejs.org);
  - Java JDK 21 (từ adoptium.net, để chạy trình giả lập);
  - Firebase CLI (qua npm).
  - Mình sẽ hỏi trước khi tải.
- **Bạn:** chạy `firebase login` một lần và tự đăng nhập Google.
- **Mình:** tạo nhánh git `firebase`. Bản Python trên nhánh main vẫn dùng bình thường.
- Xong khi: trình giả lập Firebase chạy được trên máy.

### 1. Dữ liệu và luật bảo mật
- Viết `firestore.rules`, `firestore.indexes.json` và bài kiểm tra luật.
- Xong khi: mọi bài kiểm tra luật đều đạt.

### 2. Phần tính toán
- Chuyển logic.py và các đường dẫn trong server.py sang JS (thư mục `app/static/js/backend/`).
- So sánh chéo với bản Python.
- Xong khi: kết quả trùng khớp và các kịch bản kiểm thử cũ đều đạt trên trình giả lập.

### 3. Nối giao diện
- api.js gọi phần tính toán bằng JS.
- Màn đăng nhập Google.
- Quản lý người dùng bằng email trong Cài đặt.
- Đồng bộ phần thay đổi.
- Ghi điện nước khi mất mạng.
- Kiểm tra phiên bản.
- Xong khi: dùng thử đủ các luồng trên máy tính và điện thoại với trình giả lập.

### 4. Sao lưu và Excel
- Tải và khôi phục file JSON.
- Xuất Excel bằng JS.
- Nhắc sao lưu.

### 5. Chuyển dữ liệu thật và đưa lên mạng
- Script chỉ đọc `data/nhatro.db` rồi xuất ra file JSON. File này không đưa lên GitHub.
- Deploy lên Firebase, rồi chủ nhà khôi phục từ file JSON.
- So từng con số giữa app cũ và app mới: tổng nợ của từng người thuê, doanh thu từng tháng.
- Chọn ngày chuyển sau khi thu xong tiền tháng. Từ ngày đó chỉ nhập vào app mới.

### 6. Hướng dẫn và dọn dẹp
- Viết lại HUONG-DAN.md.
- Thêm người nhà vào app.
- Giữ bản Python thêm 1–2 tháng rồi mới gỡ.

## Cập nhật sau này

- Quy trình: sửa code → chạy thử trên trình giả lập → `firebase deploy` → mọi người thấy bản mới khi mở app.
- Deploy không đụng tới dữ liệu.
- Hosting lưu lịch sử các bản đã đưa lên, nên quay lại bản trước được.
- Tính năng mới có động tới dữ liệu thì phải sửa luật bảo mật và bài kiểm tra luật cùng lúc.
- Gói Spark không làm được những việc chạy theo lịch hay cần máy chủ, như tự sao lưu hằng đêm hoặc tự gửi tin nhắc nợ.
- Tuỳ chọn: dùng GitHub Actions để tự deploy mỗi khi đẩy code lên main. Cách này cần tạo một khoá dịch vụ và lưu vào GitHub Secrets.

## Rủi ro

- **Luật bảo mật viết sai làm lộ dữ liệu.** Giảm rủi ro bằng bài kiểm tra luật cho từng vai.
- **Mất tài khoản Google của chủ nhà là mất quyền vào app.** Bật xác minh 2 bước và thêm một chủ nhà dự phòng.
- **Vượt hạn mức miễn phí thì app ngừng tới hôm sau** (không bị trừ tiền). Giảm rủi ro bằng đồng bộ phần thay đổi, và theo dõi mức dùng trong Firebase console.
- **Google đổi điều kiện gói Spark** (báo trước 30 ngày). Luôn giữ bản sao lưu JSON và Excel để chuyển đi nơi khác.
- **Repo GitHub đang công khai.** Cấu hình Firebase (apiKey, projectId) công khai là bình thường. Tuyệt đối không đưa file dữ liệu JSON hay khoá dịch vụ lên; bổ sung các mục này vào .gitignore.

## Công cụ đã cài (giai đoạn 0)

- Tất cả nằm trong `~/.local/nhatro-tools/`; xoá thư mục này là gỡ hết. Không sửa cấu hình shell: mỗi lệnh tự thêm `~/.local/nhatro-tools/node/bin` vào PATH, và thêm `~/.local/nhatro-tools/java/Contents/Home/bin` khi chạy trình giả lập.
- Các phiên bản:
  - Node.js 24.24.0, npm 11.21.3;
  - Java Temurin 21.0.13.1 (bản JRE);
  - Firebase CLI 15.39.0;
  - trình giả lập Firestore 1.22.0, nằm ở `~/.cache/firebase/emulators/`.
- Thư viện kiểm thử trong nhánh: `firebase` ^13.5.0 và `@firebase/rules-unit-testing` ^6.0.0. Lệnh `npm test` chạy các bài kiểm tra trên trình giả lập, với dự án giả `demo-nhatro`.
- Lưu ý: Firebase CLI bản 16 sẽ cần Java 25 trở lên. Khi nâng CLI lên bản đó phải tải Java mới.

## Giai đoạn 1: luật bảo mật (đã xong)

- `firestore.rules` giữ đúng quyền của server cũ:
  - Chỉ người có trong `members/{email}`, còn hoạt động và đã xác minh email, mới đọc ghi được.
  - Chủ nhà làm được mọi việc.
  - Người quản lý chỉ làm việc trong các nhà được giao. Họ không thêm sửa phòng, nhà, cài đặt hay người dùng, và không xoá được gì. Riêng hai thứ họ được bỏ: chỉ số điện nước đang ghi, và lần nộp tiền chưa được xác nhận của chính mình.
  - Khoản thu và khoản thu chi chỉ sửa được khi do mình ghi. Ngoại lệ: được gắn lại `room_id` / `tenant_id` / `property_id` của khoản thu theo hoá đơn vừa sửa.
  - `created_by`, `updated_by`, `user_id` phải đúng là người đang ghi; chủ nhà ghi null.
  - `updated_at` và `activity.at` phải là giờ máy chủ.
  - Không ai xoá hẳn được tài liệu (kể cả chủ nhà), chỉ đánh dấu `deleted`. Ngoại lệ duy nhất: chủ nhà xoá được `members/{email}` (khi xoá hoặc đổi email người quản lý).
  - Nhật ký chỉ ghi thêm; chỉ chủ nhà đọc được.
- **Cách truy vấn bắt buộc của người quản lý** (Firestore không tự lọc theo luật):
  - các collection có `property_id`: thêm `where('property_id', 'in', property_ids)`, tối đa 30 nhà;
  - `handovers`: thêm `where('user_id', '==', mã mình)`.
- **Chỉ mục ghép** trong `firestore.indexes.json`: `property_id` + `updated_at` (và `user_id` + `updated_at` cho handovers), dùng cho việc đồng bộ phần thay đổi.
- **Kiểm thử:** `test/rules.test.js` có 31 bài kiểm tra cho 6 vai (chưa đăng nhập, người ngoài, email chưa xác minh, tài khoản bị khoá, chủ nhà, người quản lý nhà 1 và nhà 2). Tất cả đều đạt trên trình giả lập.
- **Việc của giai đoạn 5:** tài liệu `members/{email}` của chủ nhà đầu tiên phải tạo tay trong Firebase console, vì chưa có ai đủ quyền tạo.

## Giai đoạn 2: phần tính toán và các chức năng (đã xong)

- **Code mới** trong `app/static/js/backend/`:
  - `logic.js`: viết lại `app/logic.py` (kiểm tra dữ liệu, tính tiền hoá đơn, làm tròn, phân bổ tiền thu theo thứ tự hoá đơn cũ trước, công nợ). Giữ cả các chi tiết của Python như cách làm tròn `round()`, định dạng `%g`, so sánh mã phòng không phân biệt hoa thường.
  - `settings.js`: cài đặt mặc định, ghép cài đặt, tạo mã nhà từ tên (từ `app/db.py`).
  - `api.js`: mọi chức năng `/api/...` của `app/server.py` (trừ đăng nhập, mở cho điện thoại, sao lưu, Excel). Giữ nguyên kiểm tra, thông báo lỗi, quyền và nhật ký. Mỗi thao tác gom thành một lần ghi.
  - `firestore-store.js`: đọc ghi Firestore. Giữ bản sao trong máy, chỉ tải phần thay đổi theo `updated_at`, ghi bằng `writeBatch` với giờ máy chủ. Máy chủ từ chối thì trả lại như cũ và báo lỗi; mất mạng thì không bắt chờ quá 10 giây (Firestore gửi sau).
- **Khác app cũ:**
  - Người dùng đăng nhập bằng Google: người quản lý có email thay cho tên đăng nhập và mật khẩu.
  - Mã số bản ghi mới là `giờ hiện tại (mili giây) × 1000 + số ngẫu nhiên`, để hai máy ghi cùng lúc không trùng mã.
  - Người quản lý mở bản ghi của nhà không được giao sẽ thấy "Không tìm thấy" thay cho "Bạn không được giao quản lý nhà này", vì máy họ không tải dữ liệu nhà đó.
  - Kiểm tra hoá đơn trùng dựa trên dữ liệu đã đồng bộ. Nếu hai máy lập cùng một hoá đơn trong cùng một lúc thì vẫn có thể trùng; khi đó xoá bớt một hoá đơn như bình thường.
- **Kiểm thử** (`npm test`, 39 bài; 2 bài trên dữ liệu thật chỉ chạy khi đặt biến `NHATRO_REAL_DB`):
  - `test/logic-diff.test.js`: bản JS và bản Python cùng tính trên 40 bộ dữ liệu ngẫu nhiên và bản sao dữ liệu thật; kết quả giống hệt.
  - `test/logic-funcs.test.js`: từng hàm kiểm tra, làm tròn, định dạng với hơn 300 đầu vào khó.
  - `test/api-diff.test.js`: 124 thao tác (chủ nhà và hai người quản lý, có cả trường hợp bị từ chối) chạy trên máy chủ Python cũ và backend JS. Phản hồi và toàn bộ dữ liệu sau cùng giống nhau. Đã thử cố ý cài lỗi để chắc phép so sánh bắt được.
  - `test/firestore-store.test.js`: chạy backend trên trình giả lập Firestore có luật bảo mật thật, mỗi người một máy. Kết quả giống khi chạy trên bộ nhớ và không lần ghi hợp lệ nào bị chặn, kể cả lượt lập 300 hoá đơn cùng lúc (hơn 600 lần ghi).
  - `test/users.test.js`: thêm, sửa, khoá, xoá người quản lý theo email.
- **Chỉ mục ghép thêm:** `properties (id, updated_at)` để người quản lý đồng bộ; `activity (user_id/property_id, id giảm dần)` cho màn Nhật ký.
- **Việc của giai đoạn 5:** khi chuyển dữ liệu, tạo thêm `config/people` và `config/summary` từ dữ liệu thật.

## Giai đoạn 3: nối giao diện (đã xong phần chạy trên máy)

- **Đăng nhập Google** (`app/static/js/views/login.js`, `cloud.js`):
  - Email chưa được thêm vào app hoặc tài khoản đã bị khoá thì thấy thông báo, kèm nút đăng xuất để chọn tài khoản khác.
  - App đã cài lên màn hình chính dùng cách chuyển trang thay cho cửa sổ bật lên.
  - Đăng xuất thì xoá dữ liệu đã lưu trong máy.
- **Gọi chức năng:** `app/static/js/api.js` gọi thẳng backend JS trong trình duyệt, giữ nguyên cách gọi `api.get/post/put/del('/api/...')` nên các màn hình gần như không phải sửa.
- **Đồng bộ:**
  - Dữ liệu lưu trong máy (IndexedDB của Firestore). Mở app thì lấy ngay từ máy, rồi chỉ tải phần thay đổi.
  - Tự tải phần thay đổi mỗi 2 phút khi đang mở app, khi quay lại app và khi có mạng lại.
- **Mất mạng:**
  - Giao diện được lưu bằng service worker (`app/static/sw.js`), nên mở được app khi không có mạng.
  - Ghi lúc mất mạng thì Firestore giữ lại và tự gửi khi có mạng. Nếu sau đó máy chủ từ chối, app báo lỗi và tải lại dữ liệu.
- **Phiên bản:**
  - `app/static/version.json` luôn được tải mới. Thấy bản mới hơn `APP_VERSION` (trong `js/version.js`) thì app nhắc tải lại trang.
  - Mỗi lần cập nhật phải tăng cả hai chỗ.
- **Cài đặt:**
  - Thêm, sửa người quản lý bằng email Google; sau khi thêm, app hiện hướng dẫn để gửi cho người đó.
  - Bỏ mã PIN, mật khẩu, mở từ xa.
  - Thêm thẻ "Mở app trên điện thoại" có mã QR.
  - Sao lưu và xuất Excel làm lại ở giai đoạn 4.
- **Thư viện Firebase** chép vào `app/static/vendor/firebase/` (`npm run vendor`), để không tải mã từ nơi khác.
- **Hosting** (`firebase.json`):
  - thư mục `app/static`;
  - CSP chỉ cho phép mã của app và các địa chỉ đăng nhập, Firestore của Google;
  - mọi file đều kiểm tra bản mới mỗi lần mở (`no-cache`).
- **Cấu hình web** của Firebase nằm trong `js/firebase-config.js`. Các giá trị này công khai theo thiết kế của Firebase; dữ liệu được bảo vệ bằng đăng nhập và `firestore.rules`.
- **Chạy thử trên máy, không đụng dữ liệu thật:** `npm run dev`.
  - Lệnh này chạy trình giả lập Firestore, đăng nhập và trang web (http://127.0.0.1:5055), rồi nạp dữ liệu giả.
  - Mở bảng điều khiển của trình duyệt, gõ `nhatroTest.signIn('chu@nha.test')` (chủ nhà) hoặc `nhatroTest.signIn('an@nha.test')` (người quản lý).
- **Đã thử trên trình giả lập:**
  - Chủ nhà đăng nhập, xem Tổng quan, ghi khoản chi, thêm người quản lý bằng email.
  - Người quản lý mới đăng nhập, chỉ thấy các mục được phép, ghi khoản chi. Dữ liệu lên Firestore đúng người ghi và đúng giờ máy chủ.
  - Email chưa được thêm thì bị chặn.
- **Còn phải thử sau khi đưa lên mạng (giai đoạn 5):** cửa sổ đăng nhập Google thật, trên máy tính và điện thoại; ghi khi tắt mạng rồi bật lại.

## Giai đoạn 4: sao lưu và Excel (đã xong)

- **Xuất Excel** (`app/static/js/backend/xlsx.js`):
  - Viết lại `app/xlsx_export.py`: cùng các sheet, cột, định dạng. File tạo ngay trong trình duyệt, không dùng thư viện ngoài.
  - Có nút ở trang Báo cáo, ở thẻ Dữ liệu trong Cài đặt, và xuất riêng từng nhà trong danh sách nhà.
  - `test/xlsx-diff.test.js` so từng sheet với bản Python trên 6 bộ dữ liệu, và kiểm tra file mở được.
- **Sao lưu** (`GET /api/backup`):
  - Chủ nhà tải toàn bộ dữ liệu về một file JSON, gồm mọi thứ trừ Nhật ký.
  - App ghi lại lúc sao lưu vào `config/summary.last_backup`.
  - Quá 30 ngày (hoặc chưa sao lưu lần nào) thì Tổng quan nhắc; thanh bên luôn hiện lần sao lưu gần nhất.
- **Khôi phục** (`POST /api/restore`):
  - Chủ nhà chọn file JSON, app hỏi lại kèm số nhà, phòng, hoá đơn trong file.
  - Dữ liệu được thay toàn bộ: bản ghi không có trong file được đánh dấu xoá.
  - Tài khoản chủ nhà đang dùng luôn được giữ, để không tự khoá mình.
  - Ghi vào Nhật ký.
- **Luật bảo mật:** chủ nhà được ghi `created_by` / `updated_by` là người khác và handovers ở trạng thái bất kỳ, để khôi phục được. Người quản lý vẫn chỉ ghi được tên mình.
- **Giới hạn của Firestore:** mỗi lượt ghi tối đa 500 thao tác, nên lượt lớn (VD lập hàng trăm hoá đơn, khôi phục) được chia thành nhiều lượt 450 thao tác, gửi cùng lúc.
- **Kiểm thử:**
  - `test/backup.test.js`: sao lưu, sửa, khôi phục rồi so dữ liệu; từ chối file sai; người quản lý không dùng được; xuất Excel.
  - Bài trên trình giả lập (`test/firestore-store.test.js`) có thêm bước sao lưu, khôi phục qua luật bảo mật thật.
  - `npm test`: 52 bài đạt (2 bài dữ liệu thật chỉ chạy khi đặt `NHATRO_REAL_DB`).
- **Giai đoạn 5 dùng lại phần này:** chuyển dữ liệu thật bằng cách xuất `data/nhatro.db` ra file JSON đúng định dạng sao lưu, rồi chủ nhà bấm Khôi phục.

## Giai đoạn 5: chuyển dữ liệu và đưa lên mạng (phần của mình đã xong)

- **Đã đưa lên mạng:** https://quan-ly-nha-tro-5f237.web.app (luật bảo mật, chỉ mục, trang web).
  - Cơ sở dữ liệu thật vẫn trống. Chưa ai được thêm vào app nên chưa ai mở được dữ liệu.
  - Đã kiểm tra: trang tải không lỗi, tiêu đề bảo mật đúng, trang đăng nhập của Firebase (`/__/auth/handler`) chạy.
- **Script chuyển dữ liệu** `scripts/export-sqlite.mjs` (`npm run export-old`):
  - Chép `data/nhatro.db` sang thư mục tạm rồi đọc, ghi file sao lưu JSON vào `migration/`. Thư mục này không đưa lên GitHub.
  - Báo lỗi nếu app cũ có tài khoản người quản lý, vì app mới cần email Google của họ (dữ liệu hiện tại chưa có ai).
  - `test/migrate.test.js`: chuyển rồi khôi phục vào app mới. Phòng, người thuê, hoá đơn, công nợ, thu chi giống hệt app cũ tính, trên dữ liệu ngẫu nhiên và bản sao dữ liệu thật.
  - Đã tạo sẵn `migration/sao-luu-tu-app-cu-20261211.json` từ dữ liệu ngày 11/12/2026: 1 nhà, 10 phòng, 12 người thuê, 61 hoá đơn, 52 lần thu, 22 khoản thu chi. Đến ngày chuyển nên chạy lại để lấy dữ liệu mới nhất.
- **Đăng nhập Google trên `web.app`:** app đặt `authDomain` bằng chính địa chỉ đang mở, để đăng nhập chạy được trên Safari và iPhone. Vì vậy OAuth client "Web client (auto created by Google Service)" trong Google Cloud > Google Auth Platform > Clients phải có thêm:
  - nguồn `https://quan-ly-nha-tro-5f237.web.app`;
  - địa chỉ quay về `https://quan-ly-nha-tro-5f237.web.app/__/auth/handler`.
  Thiếu thì Google báo `Error 400: redirect_uri_mismatch`. Đã thêm ngày 11/12/2026.
- **Cập nhật app sau này:** sửa code, chạy `npm test`, tăng phiên bản ở `app/static/js/version.js` và `app/static/version.json`, rồi `npm run deploy`. Trang đang mở sẽ nhắc tải lại.

### Việc bạn cần làm (khoảng 10 phút)

1. **Tạo tài khoản chủ nhà** (chỉ làm một lần, vì chưa có ai đủ quyền tạo):
   - Mở Firebase console > Firestore Database > Start collection, tên collection `members`.
   - Document ID: email Google bạn sẽ dùng, viết thường, VD `ten@gmail.com`.
   - Các trường:
     - `id` (number) = 1
     - `name` (string) = Chủ nhà
     - `email` (string) = email đó
     - `role` (string) = owner
     - `property_ids` (array) = để trống
     - `active` (boolean) = true
2. **Đăng nhập thử:** mở https://quan-ly-nha-tro-5f237.web.app, bấm "Đăng nhập bằng Google", chọn đúng email trên. App sẽ trống (chưa có nhà nào).
3. **Ngày chuyển** (nên chọn sau khi thu xong tiền tháng):
   - Trên máy tính, chạy `npm run export-old` trong thư mục `.worktrees/firebase` để lấy dữ liệu mới nhất. Hoặc nhờ mình chạy.
   - Trong app mới, vào Cài đặt > Dữ liệu và sao lưu > Khôi phục từ bản sao lưu, chọn file trong `migration/`.
   - So vài con số với app cũ: tổng còn phải thu ở Tổng quan, công nợ từng người thuê, thu chi từng tháng ở Báo cáo.
   - Từ hôm đó chỉ nhập vào app mới. Giữ app cũ thêm 1–2 tháng để đối chiếu.
4. **Thêm người nhà:** Cài đặt > Người quản lý > Thêm, nhập email Google của họ, rồi gửi hướng dẫn app hiện ra.

## Giai đoạn 6: hướng dẫn (đã xong phần viết)

- `HUONG-DAN.md` viết lại cho bản Firebase:
  - đăng nhập Google, dùng khi mất mạng, cập nhật app;
  - người quản lý bằng email, mở trên điện thoại bằng mã QR;
  - sao lưu, khôi phục JSON và nhắc sao lưu;
  - chuyển dữ liệu từ app cũ, bảng xử lý sự cố mới.
- Bỏ các phần chỉ có ở app cũ: mở bằng file `.command`, mã PIN, Tailscale, chạy trên máy chủ, sao lưu tự động ra `data/backups`.
- **Còn lại sau khi chuyển hẳn:** giữ bản Python trên nhánh `main` thêm 1–2 tháng. Khi không cần nữa thì gộp nhánh `firebase` vào `main` và gỡ `app/*.py` (bộ kiểm thử so sánh chéo đang dùng các file này, nên gỡ cùng lúc với chúng).
