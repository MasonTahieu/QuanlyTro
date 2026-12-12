# Kế hoạch: tự điền tờ khai đăng ký tạm trú (CT01)

Trạng thái: **đã xong bước 1 (v3.1.0), bước 2 (v3.2.0) và bước 3 (v3.3.0)**. Lập ngày 12/12/2026, sửa cùng ngày: in trên mẫu gốc, thêm phần phòng nhiều người.

## 1. Quy định đang áp dụng (đã tìm hiểu)

| Điểm | Nội dung | Nguồn |
|---|---|---|
| Văn bản | Luật Cư trú 2020 (68/2020/QH14) và **Thông tư 116/2026/TT-BCA** (ký 29/6/2026, hiệu lực 01/7/2026). Thông tư thay toàn bộ biểu mẫu cư trú CT01–CT16. | congan.angiang.gov.vn, luatvietnam.vn |
| Khi nào phải đăng ký | Đến ở ngoài xã/phường nơi thường trú **từ 30 ngày trở lên**. Ở dưới 30 ngày: chỉ **thông báo lưu trú**. | Luật Cư trú Đ27, Đ30 |
| Ai đăng ký | **Người thuê** là người có nghĩa vụ. Chủ nhà cho ý kiến đồng ý với tư cách *chủ sở hữu chỗ ở hợp pháp*, và có thể khai hộ trên VNeID. | ltvlaw.com, các bài hướng dẫn VNeID |
| Hồ sơ | Tờ khai **CT01** + giấy tờ chứng minh chỗ ở hợp pháp (thường là hợp đồng thuê). Giấy tờ nào đã có trong Cơ sở dữ liệu quốc gia thì không phải nộp lại. | Thông tư 116 (tin của Công an An Giang), ltvlaw.com |
| Ý kiến chủ nhà | 3 cách có giá trị như nhau: ký vào tờ khai; xác nhận trên VNeID; viết văn bản riêng (không cần công chứng). | Chú thích (5) của mẫu CT01 |
| Thời hạn tạm trú | Tối đa **2 năm** mỗi lần, gia hạn được nhiều lần. Phải gia hạn **trong 15 ngày trước** khi hết hạn. | Luật Cư trú Đ27, Đ28 k3 |
| Nơi nộp | Công an **xã/phường/đặc khu** nơi có phòng (không còn cấp huyện). Nộp trực tiếp, qua Cổng dịch vụ công hoặc **VNeID** (cần định danh mức 2). | Mẫu CT01, ltvlaw.com |
| Lệ phí | Nộp qua VNeID được miễn từ 01/4/2026 đến hết 31/12/2026 (theo các bài hướng dẫn, chưa đối chiếu văn bản gốc). | thuvienphapluat.vn |

Thêm từ toàn văn Thông tư 116/2026 (file Word chính thức trên Công báo Chính phủ):
- **Điều 21 khoản 1 điểm d:** biểu mẫu CT01 "in trên khổ giấy 210 mm x 297 mm (A4), in bằng mực đen trên nền giấy trắng". Biểu mẫu được dùng dạng điện tử hoặc in từ máy tính. Vì vậy app sẽ **in đúng mẫu gốc**, không tự thiết kế lại (xem 4.2).
- **Điều 12 khoản 3:** khi người thuê chấm dứt việc thuê, **người cho thuê có trách nhiệm thông báo** cho cơ quan đăng ký cư trú để xoá đăng ký tạm trú. Đây là nghĩa vụ của chủ nhà, app sẽ nhắc khi trả phòng (xem 4.4).

### Phòng nhiều người: mỗi người một tờ hay một tờ cho cả phòng?
Theo Luật Cư trú Điều 10 (bản hợp nhất 06/VBHN-VPQH 2026), **cả hai cách đều hợp lệ**:
- Người có quan hệ gia đình (vợ chồng, cha mẹ con, anh chị em ruột…) ở cùng chỗ ở thì có thể đăng ký tạm trú theo hộ gia đình.
- Người **không có quan hệ gia đình**, nếu đủ điều kiện tạm trú tại cùng một chỗ ở hợp pháp, thì **được đăng ký vào cùng một hộ**.
- Nhiều hộ có thể cùng đăng ký tạm trú tại một chỗ ở.

Chưa thấy văn bản hay hướng dẫn chính thức nào bắt buộc phải gộp hay phải tách. Chọn cho app:
- **Mặc định: mỗi người một tờ**, ai cũng là chủ hộ của mình (mục 8 ghi "Chủ hộ", mục 11 để trống). Lý do: người ở ghép hay chuyển đi lệch nhau. Nếu gộp một hộ mà chủ hộ chuyển đi trước, những người còn lại phải làm thêm thủ tục thay đổi chủ hộ (Thông tư 116, Điều 9 khoản 1). Trên VNeID, mỗi người cũng tự nộp bằng tài khoản của mình.
- **Gộp một tờ:** dành cho gia đình (vợ chồng, con…) hoặc khi người thuê muốn. Một người làm chủ hộ, những người còn lại vào bảng mục 11 kèm "mối quan hệ với chủ hộ" (VD: Vợ, Con, Bạn).

## 2. Mẫu CT01 (bản Thông tư 116/2026) — nguyên văn các mục

Khổ A4 dọc, font Times New Roman. Lấy từ **toàn văn chính thức** trên Công báo (congbao.chinhphu.vn, file Word `2026_435_116/2026/TT-BCA.docx`). Trong file đó, mẫu CT01 gồm 40 phần tử: các dòng chấm, 2 bảng 12 ô số định danh, bảng thành viên 6 cột × 9 dòng, bảng 4 ô ký và phần chú thích.

- Góc trên: "Mẫu CT01 ban hành kèm theo Thông tư số 116/2026/TT-BCA ngày 29 tháng 6 năm 2026 của Bộ trưởng Bộ Công an"
- Quốc hiệu, tiêu ngữ; tiêu đề **TỜ KHAI THAY ĐỔI THÔNG TIN CƯ TRÚ**
- Kính gửi (1): … *(cơ quan đăng ký cư trú, VD "Công an phường X, thành phố Y")*
1. Họ, chữ đệm và tên khai sinh
2. Ngày, tháng, năm sinh — 3. Giới tính
4. Số định danh cá nhân *(12 ô)*
5. Số điện thoại liên hệ — 6. Email
7. Họ, chữ đệm và tên chủ hộ (2) — 8. Mối quan hệ với chủ hộ
9. Số định danh cá nhân của chủ hộ *(12 ô)*
10. Nội dung đề nghị (3) *(3 dòng)*
11. Những thành viên trong hộ gia đình cùng thay đổi — bảng: TT · Họ, chữ đệm và tên · Ngày, tháng, năm sinh · Giới tính · Số định danh cá nhân · Mối quan hệ với chủ hộ
- 4 ô ký, mỗi ô có "……, ngày…tháng…năm…": Ý KIẾN CỦA CHỦ HỘ (4) · Ý KIẾN CỦA CHỦ SỞ HỮU CHỖ Ở HỢP PHÁP (5) · Ý KIẾN CỦA CHA HOẶC MẸ HOẶC NGƯỜI GIÁM HỘ (6) · NGƯỜI KÊ KHAI (7)
- Dòng (8) Họ và tên / Số định danh cá nhân, dưới ô (5) và (6): chỉ ghi khi xin xác nhận qua VNeID.

Cách điền cho người thuê trọ (theo chú thích của mẫu và bài hướng dẫn ltvlaw.com):
- Ở một mình: mục 7 ghi **chính mình**, mục 8 ghi **"Chủ hộ"**, mục 11 để trống.
- Mục 10, VD: *"Đề nghị đăng ký tạm trú tại phòng số 5, nhà số 18 đường Nguyễn Trãi, phường Thanh Xuân, thành phố Hà Nội, thời hạn tạm trú đến ngày 30/6/2028 theo hợp đồng thuê nhà."*
- Chủ nhà ký ô (5) "Ý kiến của chủ sở hữu chỗ ở hợp pháp", ghi nội dung đồng ý.
- Người thuê ký ô (7). Nếu nộp qua VNeID thì không phải ký.
- Người chưa đủ 18 tuổi: cha/mẹ/người giám hộ ký ô (6).

## 3. Đối chiếu với dữ liệu app đang có

| Cần cho CT01 | App đã có | Thiếu |
|---|---|---|
| Họ tên, ngày sinh, số CCCD, SĐT | Có ô nhập (`name`, `birth_date`, `id_number`, `phone`) | Dữ liệu thật hiện gần như trống: 1/12 người có CCCD, 0/12 có ngày sinh |
| Giới tính, email | — | Thêm 2 ô |
| Địa chỉ phòng | Tên phòng; nhà có ô `address` tự do (đang trống) | Tách địa chỉ nhà: số nhà/đường, phường/xã, tỉnh/thành (theo địa giới mới 2 cấp) |
| Kính gửi | — | Tự sinh "Công an " + phường/xã + tỉnh/thành, sửa được |
| Thời hạn tạm trú | `end_date` (hạn hợp đồng) | Không có hạn thì đề xuất +2 năm từ ngày vào ở (mức tối đa) |
| Chủ nhà ký ô (5), dòng (8) | Nhà có ô `owner` (tên) | Thêm số định danh của chủ nhà (chỉ chủ nhà xem/sửa được) |
| Theo dõi đã đăng ký hay chưa | — | Thêm trạng thái tạm trú cho từng người |

## 4. Tính năng đề xuất

### 4.1. Nhập thông tin nhanh bằng mã QR trên CCCD
CCCD gắn chip có mã QR ở mặt trước, chứa số CCCD, họ tên, ngày sinh, giới tính, nơi thường trú, ngày cấp. Thêm nút **"Quét CCCD"** trong form người thuê: mở camera (hoặc chọn ảnh chụp thẻ) và điền sẵn các ô. Gõ tay 12 số và họ tên có dấu là phần mất thời gian và dễ sai nhất, nên đây là chỗ tiết kiệm công nhiều nhất.
- Safari trên iPhone chưa có `BarcodeDetector`, nên phải kèm một thư viện đọc QR (VD jsQR, giấy phép Apache-2.0), đặt trong `js/vendor/` để không vi phạm CSP.
- Ảnh chỉ xử lý ngay trên máy, không tải lên, không lưu.
- Thử với CCCD thật để chắc chắn đúng định dạng các trường.

### 4.2. In tờ khai CT01 điền sẵn, **trên đúng mẫu gốc của nhà nước**
Nút **"Tờ khai tạm trú (CT01)"** trong thẻ người thuê và trong trang phòng.
- **Không tự vẽ lại mẫu.** Cắt nguyên phần mẫu CT01 từ file Word chính thức của Thông tư 116 trên Công báo thành file `CT01.docx`, đặt trong app. Giữ nguyên chữ, bảng, khổ giấy, lề và font. Chỉ bỏ phần đầu trang và số trang của Công báo.
  - Đã làm thử: phần CT01 tách ra được trọn vẹn, file mở được bằng Microsoft Word.
- Khi xuất, app chỉ **chèn chữ vào chỗ trống** của mẫu gốc:
  - viết thông tin lên các dòng chấm;
  - mỗi chữ số định danh vào một ô trong 12 ô;
  - điền từng dòng vào bảng mục 11.
  
  Các dòng "…, ngày … tháng … năm …" ở ô ký **để trống** cho người ký tự ghi: ô ký hẹp, in sẵn địa danh và ngày làm dòng tràn và đẩy tờ khai sang trang mới (đã thử trên Word).
  
  Ngoài những chỗ đó, không đổi bất cứ thứ gì của mẫu. Nội dung là của người khai, nên tờ khai vẫn là mẫu CT01 chính thức. Điều 21 Thông tư 116 cho phép in từ máy tính trên giấy A4, mực đen.
- Kết quả là file **Word (.docx)**: in ở đâu cũng được, sửa tay được, gửi qua Zalo bằng nút Chia sẻ. Nhắc in A4, đen trắng.
- Khi mẫu thay đổi (thông tư mới), chỉ cần thay file `CT01.docx` gốc. Có bài kiểm thử báo lỗi nếu mẫu mới không còn các chỗ trống app cần điền.
- Có màn **chọn người và sửa nhanh** Kính gửi, hạn tạm trú, mục 10 trước khi xuất.
- Phòng nhiều người: xem mục "Phòng nhiều người" ở phần 1. Mặc định mỗi người một tờ; tuỳ chọn gộp một tờ.
- Không nên tự viết thêm chữ vào ô ký của chủ nhà, vì người ký phải tự ghi "nội dung đồng ý". App chỉ điền họ tên và số định danh ở dòng (8) khi chọn xác nhận qua VNeID.
- Kiểm tra trước khi xuất, báo rõ còn thiếu gì: thiếu CCCD, ngày sinh, giới tính hay địa chỉ nhà; người dưới 18 tuổi thì nhắc cần cha/mẹ ký ô (6).
- Kèm tuỳ chọn **văn bản đồng ý cho đăng ký tạm trú** của chủ nhà (cách c của chú thích (5)), cho trường hợp chủ nhà không có mặt để ký.

### 4.3. Hỗ trợ nộp trên VNeID
Nộp online không cần giấy, nhưng người khai vẫn phải gõ lại địa chỉ và nội dung. Thêm màn **"Nộp trên VNeID"**:
- Hướng dẫn từng bước.
- Mỗi thông tin có nút **Sao chép**: địa chỉ tạm trú, nội dung đề nghị, thời hạn, họ tên và số định danh của chủ nhà (để gửi yêu cầu xác nhận).
- Nhắc chủ nhà vào VNeID mục chờ xác nhận để đồng ý.
- Tên các mục trên VNeID hay đổi theo phiên bản, nên chỉ hướng dẫn chung, không chụp màn hình cố định.

### 4.4. Theo dõi và nhắc việc
- Mỗi người thuê có trạng thái: *Chưa đăng ký → Đã nộp → Đã đăng ký (đến ngày…)*.
- Trang Tổng quan có thẻ **"Tạm trú"**:
  - người vào ở **quá 30 ngày** mà chưa đăng ký;
  - người sắp hết hạn tạm trú (**còn ≤ 15 ngày**, đúng hạn gia hạn của luật).
- Khi trả phòng: nhắc chủ nhà **thông báo xoá đăng ký tạm trú** cho người đó. Đây là trách nhiệm của người cho thuê theo Thông tư 116 Điều 12 khoản 3.
- File Excel: thêm cột trạng thái tạm trú ở sheet Người thuê.

## 5. Các bước làm

| Bước | Việc | Kiểm tra |
|---|---|---|
| 1 | Thêm dữ liệu: giới tính, email, trạng thái/hạn tạm trú cho người thuê; địa chỉ tách 3 phần và CCCD chủ nhà cho nhà. Sửa form, sao lưu/khôi phục, file Excel, luật Firestore (CCCD chủ nhà chỉ chủ nhà đọc được). | Bài kiểm thử backend; sao lưu cũ vẫn khôi phục được |
| 2 | Lưu mẫu gốc `CT01.docx` (cắt từ file Công báo); viết phần điền chữ vào chỗ trống; mỗi người một tờ hoặc gộp cả phòng; màn xem trước; kiểm tra thiếu thông tin. | Bài kiểm thử: ngoài chỗ điền, phần còn lại giống hệt mẫu gốc; mở bằng Microsoft Word thật và so với bản PDF của Thông tư |
| 3 | Quét QR CCCD (camera và ảnh có sẵn). | Thử bằng ảnh QR mẫu; nhờ bạn thử với một CCCD thật |
| 4 | Màn "Nộp trên VNeID" với nút sao chép. | Xem trên điện thoại |
| 5 | Theo dõi trạng thái, thẻ nhắc ở Tổng quan, cột Excel. | Bài kiểm thử mốc 30 ngày / 15 ngày |
| 6 | Hướng dẫn trong HUONG-DAN.md; đưa lên app thật. | — |

Mỗi bước là một phiên bản riêng, đưa lên app và GitHub sau khi xong.

## 6. Lưu ý về dữ liệu cá nhân
- Số CCCD là dữ liệu cá nhân, được bảo vệ theo Luật Bảo vệ dữ liệu cá nhân (hiệu lực 01/01/2026). Dữ liệu nằm trong Firestore của chủ nhà, chỉ tài khoản được thêm vào app mới đọc được. Không ghi số CCCD vào Nhật ký.
- Repo GitHub đang để công khai: chỉ chứa mã nguồn, không có dữ liệu. Ảnh QR mẫu dùng để kiểm thử phải là dữ liệu giả.
- App chỉ **chuẩn bị** hồ sơ. Việc nộp vẫn do người thuê/chủ nhà tự làm trên VNeID hoặc tại Công an phường. App không đăng nhập hay gửi gì lên hệ thống của nhà nước.

## 7. Đã làm ở bước 2 (v3.2.0)
- Mẫu gốc: `scripts/mau-goc/TT-116-2026-BCA-cong-bao-435.docx` (file Word của Công báo số 435). `scripts/build-ct01-template.py` cắt phần mẫu CT01, đánh dấu 97 chỗ trống và ghi ra `app/static/js/forms/ct01-template.js`. Mẫu đổi thì thay file gốc và chạy lại script; script báo lỗi nếu không còn tìm thấy chỗ trống nào.
- Phần điền chữ: `app/static/js/ct01-fill.js`. Màn xuất: `app/static/js/ct01.js`.
- Kiểm thử `test/ct01.test.js`: không điền gì thì chữ giống hệt mẫu gốc; điền đủ thì ngoài chỗ điền, chữ của mẫu giữ nguyên; file Word hợp lệ, khổ A4.
- Đã mở bằng Microsoft Word và so với bản PDF của Công báo: mỗi tờ khai đúng 2 trang như mẫu (trang tờ khai, trang chú thích), không có trang trắng.
- Chưa làm: văn bản đồng ý cho đăng ký tạm trú của chủ nhà (cách c của chú thích (5)).

## 8. Đã làm ở bước 3 (v3.3.0)
- Nút **Quét CCCD** trong form người thuê: camera (khung ngắm, đọc vùng giữa) hoặc chọn ảnh có sẵn (thử nhiều cỡ và nhiều vùng của ảnh).
- Đọc mã: `BarcodeDetector` nếu trình duyệt có (Chrome, Android); không có (Safari, iPhone) thì dùng jsQR 1.4.0 (Apache-2.0) đặt trong `app/static/vendor/jsqr/`, chỉ tải khi mở màn quét.
- `app/static/js/cccd.js` đọc nội dung: số định danh | CMND cũ | họ tên | ngày sinh | giới tính | nơi thường trú | ngày cấp. Kiểm tra 12 số và ngày có thật; mã không phải CCCD thì báo, không điền. Sửa chữ bị đọc nhầm mã (UTF-8 thành Latin-1).
- Kiểm thử `test/cccd.test.js` với ảnh QR dữ liệu giả `test/fixtures/cccd-qr-gia.png`. Đã thử trong trình duyệt với ảnh giả làm ảnh chụp (thu nhỏ, xoay, nhiễu), cả hai cách đọc.
- Cần thử thêm: quét CCCD thật bằng camera điện thoại (iPhone và Android). Thẻ Căn cước mẫu mới có thể có thêm trường ở cuối: app bỏ qua.
