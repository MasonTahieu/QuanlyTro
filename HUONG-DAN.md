# Hướng dẫn sử dụng App Quản Lý Nhà Trọ

App chạy ngay trên máy tính của bạn, không cần Internet và không gửi dữ liệu đi đâu cả. Toàn bộ dữ liệu nằm trong thư mục `data` cạnh file này. Một app quản lý được nhiều nhà trọ, và bạn có thể tạo tài khoản riêng cho người trông nhà.

## 1. Mở và tắt app

1. Bấm đúp vào file **Mở App Quản Lý Nhà Trọ.command**.
2. Một cửa sổ Terminal (nền chữ) hiện ra và trình duyệt tự mở trang `http://localhost:8686`.
3. Giữ cửa sổ Terminal mở trong lúc dùng app. Muốn tắt app thì đóng cửa sổ đó (bấm "Kết thúc" nếu máy hỏi).

Mẹo:

- Kéo file `.command` thả vào thanh Dock (phía bên phải, cạnh Thùng rác) để lần sau mở nhanh.
- Lưu trang `http://localhost:8686` vào dấu trang của trình duyệt. Nếu app đang chạy, mở dấu trang là dùng được ngay.
- Lỡ bấm đúp file `.command` thêm lần nữa cũng không sao: app chỉ mở lại trình duyệt, không chạy thêm bản thứ hai.

Lần đầu mở bản app có quản lý nhiều nhà, app tự chuyển dữ liệu sang dạng mới. Trước khi chuyển, app tự sao lưu dữ liệu cũ vào `data/backups`.

**Khi cập nhật app lên bản mới**: chép bản mới vào rồi bấm đúp file `.command` như bình thường. Nếu bản trước vẫn đang chạy, bản mới tự tắt nó rồi mở lên. Bản trước quá cũ, không tự tắt được, thì app nhắc bạn đóng cửa sổ Terminal cũ (bấm "Kết thúc" nếu máy hỏi) rồi bấm đúp lại file. Trong lúc đó app không đụng vào dữ liệu.

## 2. Quản lý nhiều nhà trọ

Mỗi nhà có danh sách phòng, đơn giá, phí dịch vụ, tài khoản nhận tiền và mẫu hoá đơn riêng. Dữ liệu có sẵn của bạn nằm trong nhà đầu tiên.

- **Thêm nhà**: vào **Cài đặt → Các nhà trọ → Thêm nhà**, nhập tên nhà và mã nhà (1 đến 6 chữ cái hoặc số, ví dụ `CG`). Có thể chép đơn giá, phí dịch vụ, tài khoản nhận tiền và mẫu hoá đơn từ một nhà có sẵn, rồi sửa lại sau.
- **Chọn nhà đang xem**: bấm tên nhà ở góc trên bên trái (trên điện thoại là thanh trên cùng). Chọn **Tất cả nhà** để xem gộp, hoặc chọn một nhà để chỉ xem nhà đó. Mọi trang (Tổng quan, Phòng, Hoá đơn, Báo cáo) đều theo lựa chọn này.
- Khi xem nhiều nhà, mã phòng có kèm mã nhà, ví dụ `VP P01`. Trang **Tổng quan** có thêm bảng **Các nhà**: số phòng đang thuê, tiền còn phải thu, thu trừ chi trong tháng của từng nhà. Bấm vào một nhà để xem riêng nhà đó.
- **Nội dung chuyển khoản** trên hoá đơn giờ có mã nhà, ví dụ `VP P05 T11`, để biết tiền vào tài khoản là của nhà nào. Đổi mẫu này trong **Cài đặt riêng của nhà → Hoá đơn**.
- **Khoản thu chi chung** cho nhiều nhà (ví dụ tiền đi lại, phí đăng tin): khi ghi, chọn nhà là **Chung cho các nhà**.
- **Ngừng dùng một nhà** (đã bán hoặc thôi cho thuê): **Cài đặt → Các nhà trọ → Ngừng dùng**. Nhà không còn hiện khi chọn nhà và không tính vào "Tất cả nhà", nhưng dữ liệu cũ vẫn giữ. Bấm **Dùng lại** khi cần. Chỉ xoá được nhà chưa có phòng và chưa có khoản thu chi nào.

## 3. Việc cần làm mỗi tháng

### Bước 1: Ghi điện nước và lập hoá đơn

Có thể ghi thẳng trên điện thoại ngay lúc xem đồng hồ ở nhà trọ (cần bật **Mở app trên điện thoại**, mục 8), không phải chép ra giấy rồi về nhà nhập lại.

1. Ở trang **Tổng quan**, bấm **Ghi điện nước tháng …** để đi thẳng tới tháng cần lập. Hoặc vào **Hoá đơn** và chọn tháng bằng hai nút mũi tên. Có nhiều nhà thì nên chọn từng nhà rồi ghi, cho dễ dò theo sổ ghi chỉ số.
2. Số cũ đã có sẵn từ tháng trước. Chỉ cần gõ **số mới** của điện và nước cho từng phòng.
   - Trên điện thoại, mỗi phòng là một thẻ có hai ô **Điện mới** và **Nước mới**. Số cũ hiện ngay dưới ô (ví dụ `cũ 87`). Nếu vừa thay đồng hồ hoặc số cũ bị sai, bấm vào đó để sửa. Để sang ô tiếp theo, bấm mũi tên xuống phía trên bàn phím (iPhone) hoặc nút **Tiếp** (Android).
   - Trên máy tính, bấm Enter để nhảy sang ô số mới tiếp theo.
3. Gõ đến đâu **app lưu đến đó**. Cạnh tên phòng hiện **Đã lưu** kèm giờ lưu. Số đã lưu thì mở app trên máy khác cũng thấy (ví dụ về nhà mở máy tính), kể cả khi chưa lập hoá đơn. Trang **Tổng quan** cũng ghi "đã ghi điện nước 6/10 phòng".
4. App tính ngay số dùng (ví dụ "dùng 12 kWh") và tiền tạm tính của từng phòng, đồng thời kiểm tra giúp:
   - Số mới nhỏ hơn số cũ: ô đỏ lên.
   - Số dùng khác hẳn mọi tháng, thường do gõ thừa hoặc thiếu một chữ số: ô viền vàng kèm lời nhắc, ví dụ "điện dùng 5.842 kWh, mọi tháng khoảng 99 kWh". Khi bấm lập hoá đơn, app hỏi lại một lần nữa.
5. Kiểm tra **Ngày lập**, rồi bấm **Lập N hoá đơn**. Lập trên điện thoại hay máy tính đều được. Phòng nào chưa nhập số thì để lại, lập sau cũng được.

**Mất sóng ở nhà trọ**: cứ gõ tiếp. Cạnh tên phòng sẽ hiện *Chưa lưu, sẽ thử lại*. Số vẫn giữ trên điện thoại, và app tự lưu khi có mạng trở lại hoặc lần sau mở app trên chính điện thoại đó.

### Bước 2: Gửi hoá đơn cho khách

Bấm vào một hoá đơn để xem phiếu. Phiếu có sẵn mã QR chuyển khoản đúng số tiền và nội dung (ví dụ `VP P05 T11`), khách quét bằng app ngân hàng là xong.

- **Lưu ảnh**: lưu phiếu thành ảnh PNG để gửi qua Zalo hoặc Messenger.
- **Sao chép ảnh**: chép ảnh phiếu rồi dán thẳng vào khung chat (chỉ có khi mở app trên máy tính).
- **Sao chép chữ**: chép nội dung hoá đơn dạng chữ.
- **In**: in một hoá đơn. Ở danh sách hoá đơn còn có nút **In N hoá đơn** để in cả tháng.

### Bước 3: Ghi nhận tiền khách trả

Bấm **Thu tiền** ở dòng hoá đơn trong danh sách, hoặc trong phiếu hoá đơn. Nút **Thu tiền** ở trang Tổng quan mở sẵn danh sách các phòng chưa trả. Kiểm tra số tiền, ngày và hình thức rồi bấm **Xác nhận đã thu**.

- Khách trả **thiếu**: phần còn lại tự thành nợ và hiện trên hoá đơn tháng sau ("nợ cũ").
- Khách trả **dư**: phần dư tự trừ vào hoá đơn sau.
- Khách nợ nhiều tháng: tiền trả được trừ vào **tháng cũ nhất trước**. Lịch sử thu tiền ở mỗi hoá đơn ghi rõ lần thu đó trả cho những kỳ nào, và ai thu nếu bạn có người quản lý.
- Muốn **bỏ qua tiền lẻ** (ví dụ khách trả 2.250.000 cho hoá đơn 2.256.000): nhập số tiền thực nhận rồi tích ô **Miễn … đ còn thiếu**. Phần miễn được ghi là giảm trừ trên hoá đơn, không thành nợ.
- Ghi nhầm thì mở hoá đơn, ở **Lịch sử thu tiền** bấm biểu tượng thùng rác để xoá lần thu đó rồi ghi lại.
- **Xoá một hoá đơn đã thu tiền** (ví dụ lập nhầm): app hỏi bạn muốn làm gì với số tiền đã thu. Chọn **Giữ lại tiền đã thu** nếu khách thật sự đã trả tiền: số tiền đó tự trừ vào hoá đơn khác của khách. Chỉ chọn **Xoá cả tiền đã thu** khi lần thu đó cũng ghi nhầm.

### Bước 4: Theo dõi

Trang **Tổng quan** cho biết ngay:

- Tổng tiền **còn phải thu** và phòng nào chưa trả hết.
- Ô của từng phòng: đỏ là còn nợ, có dấu tím **Đã thu** là đã trả đủ.
- Mục **Cần chú ý**: hợp đồng sắp hết hạn, phòng chưa có hoá đơn tháng này, nợ lâu ngày, khách đã trả phòng mà còn nợ.
- Nếu có người quản lý: số tiền mặt mỗi người đang giữ (xem mục 10).

Mở app trên máy nào (máy tính, điện thoại) cũng xem được cùng một dữ liệu:

- **Điện nước từng tháng**: vào **Hoá đơn**, chọn tháng. Danh sách hoá đơn có cột **Điện**, **Nước** ghi số dùng của từng phòng. Tháng đang ghi dở thì phần **Ghi chỉ số điện nước** hiện số đã ghi và giờ lưu.
- **Thu chi từng tháng**: vào **Báo cáo**, bấm vào tháng (mục 5).

## 4. Phòng và người thuê

- **Phòng**: thêm, sửa giá thuê và chọn các phí dịch vụ áp dụng cho từng phòng. Khi có nhiều nhà, form thêm phòng có ô **Nhà**, mặc định là nhà đang xem. Trang chi tiết phòng có người đang ở, toàn bộ hoá đơn, khách cũ và các khoản thu chi gắn với phòng.
- **Thêm người thuê**: họ tên, số điện thoại, CCCD, ngày vào ở, ngày hết hạn hợp đồng, tiền cọc, số người ở. Có nút chọn nhanh hợp đồng 6, 12, 24 tháng và cọc 1 hoặc 2 tháng tiền phòng.
- **Người ở cùng**: số người của phòng là tổng "số người ở" của mọi hồ sơ đang thuê trong phòng. Phí tính theo đầu người (nếu có) dùng số này. Vì vậy khi tạo hồ sơ riêng cho người ở cùng, đừng tính họ thêm một lần nữa trong số người của hồ sơ chính.
- **Hoá đơn lẻ**: khách vào ở hoặc trả phòng giữa tháng thì dùng **Lập hoá đơn lẻ**, mở mục *Tính tiền phòng theo số ngày ở* để app tự tính tiền theo ngày.
- **Trả phòng**: mở người thuê, bấm **Trả phòng**. Nếu còn tiền chưa tính, bấm **Lập hoá đơn cuối** trước. Sau đó chọn:
  - *Trừ tiền cọc vào nợ*: dùng tiền cọc để trừ nợ còn lại.
  - *Hoàn cọc cho khách*: số tiền cọc trả lại khách.
  - Phần cọc giữ lại (nếu có) có thể ghi luôn vào sổ thu.

## 5. Thu chi (nằm trong Báo cáo)

Thu chi nằm trong mục **Báo cáo**, không còn mục riêng. Bấm **Báo cáo**, rồi bấm vào một tháng (ở bảng hoặc cột trên biểu đồ) để xem tháng đó:

- **Tổng thu** (tiền phòng và thu khác), **Tổng chi** và **Còn lại**.
- **Từng khoản** thu, chi trong tháng. Lọc theo Thu hoặc Chi, theo hạng mục, hoặc gõ tìm theo nội dung, số phòng. Dòng **Cộng** cuối bảng là tổng các khoản đang hiện.
- Khi xem tất cả các nhà: bảng **Từng nhà** cho biết mỗi nhà thu, chi bao nhiêu trong tháng. Bấm tên nhà để xem riêng nhà đó.

Dùng nút mũi tên cạnh tên tháng để sang tháng trước, tháng sau. Bấm **Báo cáo năm …** ở trên cùng để quay lại. Muốn xem mọi khoản của cả năm, bấm dòng **Cả năm** ở cuối bảng các tháng. Ở trang Tổng quan, nút **Xem từng khoản** mở thẳng tháng hiện tại.

Tiền phòng khách trả được tự động ghi vào, bạn không cần nhập lại. Các khoản khác thì bấm **Khoản thu** hoặc **Khoản chi** (có ở trang Báo cáo và trang từng tháng), ví dụ:

- Chi: tiền điện, nước trả cho nhà cung cấp, sửa chữa, mua sắm.
- Thu: tiền giữ xe, tiền cọc giữ lại.

Ghi từ trang một tháng đã qua thì ngày mặc định nằm trong tháng đó (ngày cuối tháng), để khoản vừa ghi hiện ngay trong tháng đang xem. Vẫn sửa được ngày trước khi lưu.

Có nhiều nhà thì mỗi khoản thuộc một nhà, hoặc **Chung cho các nhà**. Khoản do người quản lý ghi có dòng chữ nhỏ cho biết ai ghi. Bấm vào một khoản để xem hoặc sửa. Danh sách hạng mục sửa trong **Cài đặt → Hạng mục thu chi**.

## 6. Báo cáo

Chọn năm để xem:

- Tổng thu, tổng chi, lợi nhuận và tiền hoá đơn đã lập.
- Biểu đồ thu chi từng tháng (rê chuột lên cột để xem số), kèm bảng số liệu bên dưới. Bấm vào cột hoặc tên tháng để xem từng khoản của tháng đó (mục 5). Trên điện thoại, bảng chỉ hiện Thu, Chi, Còn lại cho vừa màn hình.
- Doanh thu từng phòng: tiền phòng, điện, nước, dịch vụ, đã thu, còn nợ.
- Chi theo hạng mục.
- Khi xem tất cả nhà: mục **So sánh các nhà** với thu, chi, lợi nhuận từng nhà trong năm.

Bấm **Xuất Excel** để tải dữ liệu ra file Excel. Đang xem một nhà thì file chỉ có nhà đó.

Lưu ý: thu chi tính theo **ngày nhận tiền thực tế**. Doanh thu theo phòng tính theo **tháng của hoá đơn**.

## 7. Cài đặt

- **Các nhà trọ**: thêm nhà, sửa cài đặt, ngừng dùng, tải file Excel riêng từng nhà.
- **Người quản lý**: tài khoản cho người trông nhà (xem mục 9).
- **Cài đặt riêng của nhà** (có nhiều nhà thì chọn nhà ở ô cạnh tiêu đề):
  - **Thông tin nhà trọ**: tên, mã nhà, địa chỉ, số điện thoại in trên đầu hoá đơn.
  - **Đơn giá điện nước và phí dịch vụ**: giá mới chỉ áp dụng cho hoá đơn lập sau đó. Hoá đơn cũ giữ nguyên giá lúc lập.
  - **Hoá đơn**: cách làm tròn tổng tiền, mẫu nội dung chuyển khoản, bật hoặc tắt mã QR, lời nhắn cuối hoá đơn.
  - **Tài khoản nhận tiền**: ngân hàng, số tài khoản, tên chủ tài khoản. Nên quét thử mã QR mẫu bằng app ngân hàng để chắc chắn tên hiện ra đúng.
- **Cài đặt chung cho mọi nhà**: hạng mục thu chi, nhắc hạn hợp đồng (báo trước bao nhiêu ngày), mở app trên điện thoại (mục 8), dữ liệu và sao lưu (mục 12).

## 8. Mở app trên điện thoại và khi đi xa

Dữ liệu vẫn chỉ nằm trên máy tính, nên máy tính phải đang bật và đang mở app. Mọi thiết bị đăng nhập đều dùng chung dữ liệu đó. Ví dụ ghi điện nước trên điện thoại xong, máy tính sẽ thấy khi mở trang, hoặc khi quay lại trang sau ít nhất 30 giây.

1. Trên máy tính, vào **Cài đặt → Mở app trên điện thoại**, tích **Cho phép mở từ điện thoại**, đặt mã PIN 4 đến 8 chữ số, bấm **Lưu**.
2. Lần đầu bật: đóng cửa sổ Terminal rồi mở lại app.
3. Nếu macOS hỏi có cho phép "python3" nhận kết nối không, chọn **Cho phép**.
4. Quay lại **Cài đặt**: phần *Trong cùng Wi-Fi* của thẻ này giờ hiện địa chỉ và mã QR. Điện thoại dùng chung Wi-Fi với máy tính thì quét mã bằng camera, rồi nhập PIN.
5. Trên iPhone, mở bằng Safari, bấm nút Chia sẻ rồi chọn **Thêm vào MH chính** để có biểu tượng như một app.

**Khi đi xa**: dùng Tailscale (miễn phí), không cần mở cổng mạng hay thuê máy chủ.

1. Cài Tailscale trên máy tính chạy app và trên điện thoại (tải tại tailscale.com/download).
2. Đăng nhập cùng một tài khoản Tailscale ở cả hai nơi.
3. Mở lại **Cài đặt → Mở app trên điện thoại**: phần *Khi đi xa* hiện địa chỉ Tailscale và mã QR. Trên điện thoại bật Tailscale rồi mở địa chỉ đó.

Khi tính năng này đang bật, app giữ cho máy tính không tự ngủ. Nếu là laptop, hãy cắm sạc và **để mở nắp**: gập nắp máy vẫn ngủ và điện thoại sẽ không vào được.

- **Đổi mã PIN**: nhập mã mới rồi bấm **Lưu**. Các thiết bị đang dùng mã cũ phải đăng nhập lại.
- **Tắt**: bỏ tích, lưu lại rồi mở lại app. Mọi thiết bị khác bị đăng xuất.
- Trên chính máy tính chạy app thì không cần nhập PIN.

## 9. Người quản lý

Tạo tài khoản riêng cho người trông nhà. Họ chỉ thấy các nhà được giao và không xoá hay đổi cài đặt được.

**Tạo tài khoản**: **Cài đặt → Người quản lý → Thêm người quản lý**. Nhập tên, số điện thoại, tên đăng nhập (app tự gợi ý, ví dụ `hoa.tran`), mật khẩu (bấm **Tạo ngẫu nhiên** cho nhanh), rồi tích các nhà giao cho người này. Sau khi lưu, app hiện tên đăng nhập và mật khẩu kèm nút sao chép để bạn gửi cho họ.

**Người quản lý mở app**: họ dùng điện thoại hoặc máy tính của mình, nên bạn cần bật **Mở app trên điện thoại** (mục 8). Ở màn đăng nhập, họ chọn **Người quản lý** rồi nhập tên đăng nhập và mật khẩu. Nếu họ ở xa, có hai cách: chia sẻ máy tính chạy app cho tài khoản Tailscale của họ (trong trang quản lý của Tailscale), hoặc chạy app trên máy chủ (mục 15).

Người quản lý **được** làm, với các nhà được giao:

- Thêm và sửa người thuê, trả phòng.
- Ghi điện nước, lập và sửa hoá đơn, gửi hoá đơn cho khách.
- Thu tiền, ghi khoản thu chi, sửa khoản do chính họ ghi.
- Báo đã nộp tiền mặt cho chủ nhà.

Người quản lý **không** làm được: xoá bất cứ thứ gì; thêm hoặc sửa phòng, nhà; đổi cài đặt và đơn giá; xuất Excel, sao lưu, khôi phục; xem nhật ký hoạt động; xem các nhà không được giao. Khoản thu chi do chủ nhà ghi thì họ chỉ xem được.

Quản lý tài khoản (ở **Cài đặt → Người quản lý**):

- **Sửa**: đổi tên, nhà được giao, hoặc đặt mật khẩu mới khi họ quên. Đặt mật khẩu mới sẽ đăng xuất họ khỏi mọi thiết bị.
- **Khoá**: người nghỉ việc thì khoá tài khoản, họ bị đăng xuất ngay. Bấm **Mở khoá** để cho dùng lại.
- **Xoá**: chỉ xoá được tài khoản chưa làm việc gì trong app. Người đã thu tiền hay ghi sổ thì dùng **Khoá**, để lịch sử vẫn ghi đúng tên người đã làm.
- Người quản lý tự đổi mật khẩu ở mục **Tài khoản** trong app của họ.

## 10. Tiền mặt người quản lý đang giữ

App tự tính số tiền mặt mỗi người quản lý đang cầm:

> tiền mặt họ thu của khách + các khoản thu khác họ ghi − các khoản chi họ ghi − tiền đã nộp cho chủ nhà

Tiền khách chuyển khoản vào tài khoản của bạn không tính vào đây.

- Người quản lý thấy số này ở **Tổng quan**. Khi đưa tiền cho bạn, họ bấm **Nộp tiền cho chủ** và nhập số tiền.
- Bạn thấy lần nộp đó ở **Tổng quan**, mục **Tiền người quản lý đang giữ**. Nhận đủ tiền thì bấm **Đã nhận**; chưa nhận thì bấm **Chưa nhận** để huỷ. Chỉ khi bạn bấm **Đã nhận** số tiền mới được trừ khỏi tiền họ đang giữ.
- Bạn cũng có thể tự ghi một lần nhận tiền bằng nút **Ghi đã nhận** ở dòng của người đó.

## 11. Nhật ký hoạt động

Trang **Nhật ký** (chỉ chủ nhà thấy) ghi lại ai đã làm gì, lúc nào, ở nhà nào: thu tiền, lập và sửa hoá đơn, ghi thu chi, thêm người thuê, đăng nhập, đổi mã PIN, khoá tài khoản… Các việc xoá được đánh dấu màu đỏ.

Lọc theo người làm (chủ nhà hoặc từng người quản lý) và theo nhà. Bấm **Xem các việc cũ hơn** ở cuối trang để xem tiếp.

## 12. Sao lưu và khôi phục

- Mỗi ngày có mở app, app **tự sao lưu** một bản vào thư mục `data/backups` (giữ 30 bản tự động gần nhất). Trước khi khôi phục hoặc nhập lại Excel, app cũng tự sao lưu.
- Nên định kỳ bấm **Cài đặt → Tải bản sao lưu** rồi cất file sang USB, Google Drive hoặc iCloud, phòng khi máy tính hỏng.
- **Khôi phục**: **Cài đặt → Khôi phục từ bản sao lưu**, chọn file `.db` đã lưu. Chỉ làm được trên máy tính chạy app.
- Khôi phục chỉ đưa **dữ liệu nhà trọ** (nhà, phòng, người thuê, hoá đơn, thu chi) về lúc sao lưu. Tài khoản người quản lý, mã PIN và nhật ký hoạt động giữ như hiện tại. Vì vậy người đã bị khoá không dùng lại được nhờ một bản sao lưu cũ, và nhật ký vẫn còn các việc đã làm sau lúc sao lưu.
- **Chuyển sang máy khác**: chép nguyên thư mục *App Quản lý nhà trọ* (gồm cả `app` và `data`) sang máy mới rồi bấm đúp file `.command`.

## 13. Excel

- **Xuất file Excel** (ở Cài đặt hoặc Báo cáo): các trang tính Tổng hợp, Phòng, Người thuê, Hoá đơn, Thanh toán, Thu chi, Cài đặt. Khi có nhiều nhà, file có thêm trang **Theo nhà**.
- **Nhập từ file Excel** (theo mẫu file cũ): app hỏi nhập thành **nhà mới**, hay **thay toàn bộ dữ liệu** của nhà đang xem. Chọn thay dữ liệu thì app tự sao lưu trước khi nhập.

## 14. Dữ liệu chuyển từ file Excel cũ

Khi nhập từ file Excel, app ghi lại những chỗ nên kiểm tra lại (ví dụ phòng chưa có tên người thuê, khách cũ còn nợ hoặc trả dư) và cả những chỗ app đã tự xử lý (ví dụ khoản chi không có ngày được gán ngày 05 của tháng kèm ghi chú *(ngày ước tính khi nhập từ Excel)*, khoản thu thiếu không quá 1.000 đ được ghi là "Làm tròn"). Xem ở trang **Tổng quan**, nút **Xem chi tiết**.

Ghi chú về dữ liệu đã nhập của nhà bạn (các chỗ cần kiểm tra, vì sao số trong app khác file Excel) nằm trong file **GHI-CHU-RIENG.md** cùng thư mục. File này chỉ có trên máy, không đưa lên GitHub.

## 15. Chạy app trên máy chủ (nâng cao)

Dùng khi bạn không muốn để máy tính ở nhà bật suốt ngày, hoặc có nhiều người quản lý ở nhiều nơi. App chạy trên một máy luôn bật (máy chủ thuê hoặc một máy tính nhỏ đặt ở nhà), ai cũng mở được bằng trình duyệt. Máy chủ cần Python 3.9 trở lên.

1. Chép thư mục `app` lên máy chủ. Muốn mang theo dữ liệu hiện có thì chép cả thư mục `data`.
2. Đặt mã PIN của chủ nhà. Thay `12345678` bằng mã của bạn, nên dùng đủ 8 chữ số và tránh dãy dễ đoán:

   ```bash
   python3 app/server.py --set-pin 12345678
   ```

3. Chạy app ở chế độ máy chủ:

   ```bash
   python3 app/server.py --server
   ```

   App nhận kết nối ở cổng 8686. Đổi cổng bằng `--port`, đổi nơi lưu dữ liệu bằng `--db`.

Ở chế độ máy chủ, ai cũng phải đăng nhập, kể cả trên chính máy chủ: chủ nhà dùng mã PIN, người quản lý dùng tài khoản riêng. Nhập sai nhiều lần thì app tạm chặn đăng nhập vài phút. Các việc chỉ làm được trên máy chạy app (khôi phục, nhập Excel) thì chủ nhà làm được sau khi đăng nhập.

Nên làm thêm để an toàn:

- **Dùng HTTPS**: để một chương trình như Caddy hoặc nginx nhận kết nối HTTPS rồi chuyển vào app. Khi đó chạy app với `--host 127.0.0.1` để app chỉ nhận kết nối từ chương trình đó, và thêm `--allow-host ten-mien-cua-ban.vn` để app chấp nhận tên miền của bạn. Không dùng HTTPS thì mật khẩu và dữ liệu đi qua mạng ở dạng đọc được.
- Hoặc không mở app ra Internet: cài Tailscale trên máy chủ và trên thiết bị của từng người, rồi mở app qua địa chỉ Tailscale.
- App vẫn tự sao lưu vào `data/backups` trên máy chủ. Thỉnh thoảng tải bản sao lưu về máy của bạn.
- Muốn app tự chạy lại khi máy chủ khởi động lại, dùng công cụ quản lý dịch vụ của máy chủ (ví dụ systemd trên Linux).

## 16. Khi gặp sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Trình duyệt không tự mở | Mở trình duyệt và gõ `http://localhost:8686`. Nếu cổng 8686 bận, app tự dùng cổng khác và ghi địa chỉ trong cửa sổ Terminal. |
| macOS báo không mở được file `.command` | Bấm chuột phải vào file, chọn **Mở**, rồi bấm **Mở** lần nữa. |
| Báo "Không tìm thấy Python 3" | Cài Python tại python.org/downloads rồi bấm đúp lại file. |
| Trang báo không kết nối được | Cửa sổ Terminal đã bị đóng. Bấm đúp lại file `.command`. |
| Trang báo **Cần mở lại app** | Bản app cũ vẫn đang chạy sau khi cập nhật. Đóng cửa sổ Terminal của app (bấm "Kết thúc" nếu máy hỏi), bấm đúp file `.command`, rồi bấm **Đã mở lại, tải lại trang**. |
| Trang báo **App vừa được cập nhật** | Trang được mở từ trước khi cập nhật. Bấm **Tải lại trang**. |
| Điện thoại không vào được | Kiểm tra máy tính đang bật, không gập nắp, app đang mở. Trong nhà: điện thoại và máy tính dùng chung Wi-Fi. Khi đi xa: Tailscale đang bật ở cả hai nơi. Lần đầu bật tính năng thì phải mở lại app. |
| Máy tính chưa thấy số điện nước vừa ghi trên điện thoại | Trên điện thoại, xem cạnh tên phòng đã có chữ **Đã lưu** chưa. Nếu là *Chưa lưu, sẽ thử lại* thì điện thoại đang mất kết nối với app: chờ có mạng hoặc mở lại app trên điện thoại. Trên máy tính, tải lại trang để lấy số mới nhất. |
| Báo "Phòng … đã có hoá đơn tháng …" khi bấm lập hoá đơn | Hoá đơn phòng đó vừa được lập trên máy khác, nên app chưa lập thêm hoá đơn nào. Danh sách đã tự cập nhật: kiểm tra lại rồi bấm lập cho các phòng còn lại. |
| Quên mã PIN | Trên máy tính chạy app không cần PIN: vào **Cài đặt → Mở app trên điện thoại** đặt mã mới. Ở chế độ máy chủ: chạy lại lệnh `--set-pin` trên máy chủ. |
| Người quản lý quên mật khẩu | **Cài đặt → Người quản lý → Sửa**, đặt mật khẩu mới rồi gửi cho họ. |
| Người quản lý báo không thấy một nhà | Kiểm tra nhà đó đã được tích trong tài khoản của họ (**Cài đặt → Người quản lý → Sửa**). |
| Không thấy mục **Thu chi** | Thu chi đã gộp vào **Báo cáo**: bấm **Báo cáo** rồi bấm vào tháng cần xem (mục 5). |
| Lỡ xoá hoặc sửa nhầm dữ liệu | Xem **Nhật ký** để biết ai đã làm gì, lúc nào. Muốn quay lại: **Cài đặt → Khôi phục từ bản sao lưu**, chọn bản trong `data/backups` có thời gian trước lúc sửa nhầm. |
