# AI Live Commerce: tuần tự triển khai

## Phạm vi đã thống nhất

- PDF đính kèm là đề xuất sản phẩm để tham khảo; chỉ thị thực hiện đến từ người dùng.
- Người dùng đã xác minh quyền livestream TikTok. Không làm lại bước xác minh này.
- Làm tuần tự, hoàn tất từng bước và kiểm tra điểm bàn giao trước khi chuyển bước.
- Người dùng tự làm thao tác cần tài khoản, thông tin xác thực, xác minh sự thật sản phẩm và cấu hình thiết bị. Codex làm code, schema, hướng dẫn và tích hợp trong repo.

## Trạng thái hiện tại

- **Đã làm:** dashboard mô phỏng; PostgreSQL healthy tại cổng `5433`; API catalog đã kết nối DB; dashboard đọc/ghi sản phẩm qua API; migration media `002_product_media.sql` và retrieval `003_ai_retrieval.sql` đã được áp dụng; form nhập có nội dung giới thiệu, thông số, từ khóa và FAQ.
- **Đã có dữ liệu thật:** người dùng xác nhận đã thêm và duyệt năm sản phẩm.
- **Đã hoàn tất cho demo:** bước 4 dùng Gemini Free Tier để soạn câu trả lời có căn cứ, bàn giao câu thiếu dữ liệu và giữ bản nháp chờ duyệt.
- **Đã hoàn tất:** bước 5 — Gemini TTS tiếng Việt phát qua trình duyệt; OBS bắt đúng tiếng Chrome/Edge qua Application Audio Capture; Image Reaction đổi ảnh theo tiếng TTS trong lần thử thực tế.
- **Đã hoàn tất phần code dashboard/AI:** màn hình dọc có vòng ảnh; dashboard có preview `/display`, sản phẩm/media đang phát, nhãn mô phỏng rõ ràng và trạng thái reader. Còn người dùng kiểm tra preview sau khi tải lại trang.
- **Đã làm phần code đọc comment:** backend có adapter TikFinity Desktop Event API; dashboard có điều khiển kết nối, hiển thị bình luận TikTok và công tắc AI opt-in. Còn cài/kết nối TikFinity trên máy và thử comment đầu-cuối.
- **Còn bước 7:** người dùng nối OBS với TikTok theo phương thức tài khoản đã được cấp; sau khi comment reader chạy, diễn tập có giám sát trước live thật.

## Thứ tự công việc và người phụ trách

### 1. Khởi chạy PostgreSQL local — người dùng thao tác, Codex hỗ trợ

- Người dùng: tạo `db/.env` từ `db/.env.example`, tự đặt mật khẩu và chạy `docker compose up -d` trong thư mục `db`.
- Codex: xử lý lỗi cấu hình/schema nếu có; không cần người dùng gửi mật khẩu.
- Hoàn tất khi PostgreSQL báo healthy và schema `shops`, `products`, `product_variants`, `inventory`, `product_faq` đã được tạo.
- **Điểm dừng:** chưa chuyển sang nhập dữ liệu thật nếu DB chưa sẵn sàng.

### 2. API quản lý catalog — Codex (hoàn tất)

- Tạo backend kết nối PostgreSQL và API thêm/xem/sửa/lưu trữ sản phẩm, biến thể, tồn kho, FAQ và duyệt dữ liệu.
- Chỉ API duyệt mới được chuyển sản phẩm/FAQ sang trạng thái AI có thể sử dụng; sửa dữ liệu đã duyệt sẽ đưa về nháp.
- Không đưa thông tin xác thực vào mã nguồn hoặc log.
- **Đã làm:** health endpoint, danh sách/tạo/sửa/duyệt/lưu trữ sản phẩm, thêm biến thể và tồn kho, tạo/duyệt FAQ, audit log, và các điều kiện duyệt an toàn.
- Người dùng đã chạy API và xác nhận endpoint trả `status=ok`, `database=connected`.

### 3. Nối dashboard, media và nhập sản phẩm — hoàn tất

- Codex đã thay local storage catalog bằng API; form nhập/sửa sản phẩm gồm SKU, danh mục, giá niêm yết/live, mô tả, thuộc tính biến thể, tồn kho và thông tin giao hàng. Media upload local và duyệt ảnh/video đã được thêm. Thay đổi dữ liệu đã duyệt sẽ đưa sản phẩm về nháp.
- Người dùng: cung cấp thông tin thật đã kiểm tra cho tối thiểu năm sản phẩm (tên/SKU, giá thường và giá live nếu có, biến thể, tồn kho theo biến thể, mô tả/điểm bán, giao hàng, FAQ đã xác nhận).
- Codex: nhập hoặc hỗ trợ nhập dữ liệu; người dùng kiểm tra lần cuối và duyệt từng sản phẩm.
- Người dùng đã áp dụng các migration, thêm năm sản phẩm thật và xác nhận đã duyệt toàn bộ sản phẩm.
- Form nhập sản phẩm và media có các trường giới thiệu, giá, biến thể/tồn kho, giao hàng, thông số, alias/từ khóa và FAQ. API tìm kiếm chỉ lấy sản phẩm đã duyệt cùng các thông tin khớp câu hỏi.
- Hoàn tất khi có tối thiểu năm sản phẩm thật đã duyệt; đã đạt.

### 4. Chọn model AI và quy tắc trả lời — hoàn tất cho demo miễn phí

- Bản demo hiện dùng Gemini API Free Tier với `gemini-3.5-flash-lite`; chưa bật billing, không có paid fallback.
- Codex đã nối dashboard tới API tra cứu catalog đã duyệt rồi mới yêu cầu Gemini soạn câu trả lời. Trường hợp mơ hồ/thiếu dữ liệu/lỗi sẽ chuyển người vận hành; mọi bản nháp cần duyệt trước khi phát giọng.
- Người dùng đã cấu hình API key local; không gửi key qua chat.
- Đã xác nhận: các câu hỏi mơ hồ/thiếu dữ liệu được bàn giao, không tự đoán.
- Người dùng đã xác nhận câu hỏi về kích thước mặt bàn Studio Desk nhận câu trả lời đúng theo catalog. Câu thiếu căn cứ/mơ hồ đã được kiểm tra là bàn giao; bản nháp vẫn cần người vận hành duyệt.
- Sau này đổi sang model/provider trả phí là một lần nâng cấp riêng, cần cấu hình và chạy lại các kiểm tra an toàn; không chặn bước demo hiện tại.

### 5. Dựng thử OBS với Image Reaction — miễn phí, đơn giản

- Người dùng chọn tạm thời plugin Image Reaction cho OBS Studio: hai ảnh trạng thái im lặng/đang nói, chuyển theo mức âm thanh micro. Không cần avatar 3D hay ứng dụng phụ.
- Người dùng chuẩn bị ảnh PNG có quyền sử dụng (miệng đóng/mở), cài plugin tương thích với OBS Studio. Để thử yêu cầu AI nói, chọn nguồn **Application Audio Capture** của Chrome/Edge (dashboard phát TTS); Image Reaction theo dõi nguồn OBS này.
- Dashboard đã phát WAV qua trình duyệt sau khi bấm **Duyệt & đọc** hoặc **Nghe thử**; chưa cần thêm audio cable hoặc thay đổi tích hợp TTS trong app. Codex đã ghi hướng dẫn cấu hình vào `app/README.md`.
- Codex hỗ trợ tinh chỉnh ngưỡng phản ứng và bố cục OBS sau khi plugin đã hiện trong danh sách Sources. Khi dùng phiên live với người vận hành nói trực tiếp, chuyển Image Reaction sang nguồn microphone.
- PDF đề xuất bố cục vùng người dẫn, sản phẩm, giá và ưu đãi. Avatar đặt nhỏ; cần trình bày sản phẩm thật và tương tác trực tiếp.
- TikTok Shop LIVE yêu cầu tương tác nói thời gian thực và hạn chế AI voice/âm thanh ghi sẵn; TTS qua OBS chỉ thử nội bộ đến khi được TikTok xác nhận. Với phiên live có người vận hành, plugin bắt giọng nói trực tiếp.
- **Điểm bàn giao nội bộ:** ảnh chuyển theo tiếng TTS đã duyệt/phát thử, OBS nhận được hình/tiếng rõ, sản phẩm và giá hiển thị chính xác. Đây chưa phải xác nhận rằng TTS được phép phát trên TikTok Shop LIVE.
- Chưa tự tạo hoặc phát hình/giọng AI ra livestream khi chưa có lựa chọn của người dùng.
- Tài sản tải từ bên thứ ba cần kiểm tra quyền dùng thương mại của chính model/từng phụ kiện; quyền của VRoid Studio không tự cấp quyền cho mọi tài sản bên ngoài.

### 6. Màn hình phát sóng và dashboard điều khiển — code hoàn tất, chờ xem preview

- Dashboard là nội dung hình ảnh dành cho người xem, không chỉ bảng điều khiển nội bộ. Cần có chế độ phát sóng gọn, toàn màn hình/khung dọc để OBS lấy bằng Browser Source.
- Chế độ này trình bày media sản phẩm đã duyệt, tên/giá và câu trả lời AI đang phát. Avatar Image Reaction được đặt thành một lớp trong scene OBS và phản ứng với đúng nguồn âm thanh AI.
- Scene OBS ghép màn hình phát sóng của dashboard và avatar; nguồn phát OBS sẽ được cấu hình để đưa hình/tiếng lên TikTok ở bước 7. Chọn bố cục theo media sản phẩm của shop; không mặc định cần webcam quay sản phẩm thật.
- Codex: làm chế độ phát sóng trong dashboard và điểm đồng bộ nội dung giữa trang vận hành với màn hình OBS. Người dùng: thêm màn hình dashboard và avatar vào scene, chỉnh bố cục/âm thanh và xác nhận preview.
- Hoàn tất khi preview OBS hiển thị đúng sản phẩm, giá, nội dung trả lời, avatar chuyển trạng thái theo tiếng đọc và tiếng ra đúng một lần.

#### Break task bước 6

- [x] Tạo `/display` theo khung dọc 9:16 cho OBS Browser Source; trình bày media đã duyệt, tên, mô tả và giá. Khi giới thiệu chung, tự chuyển tuần tự qua ảnh/video mỗi 8 giây và lặp lại; khi vừa trả lời câu hỏi thì giữ hình liên quan 14 giây rồi tiếp tục vòng ảnh.
- [x] Đồng bộ sản phẩm đang chọn/câu trả lời đã duyệt sang `/display`; tự gỡ nội dung nếu sản phẩm bị bỏ duyệt/lưu trữ.
- [x] Câu trả lời AI trả productId và mediaId. Khi duyệt, dashboard chuyển đúng sản phẩm và ảnh/video minh họa lên màn hình.
- [x] Dùng sản phẩm đang trình chiếu làm ngữ cảnh cho câu hỏi nối tiếp nếu comment không nêu rõ sản phẩm; câu nêu sản phẩm khác không bị ép vào sản phẩm đang trình chiếu.
- [x] Thêm sửa ghi chú cho từng ảnh/video; metadata ghi chú được đưa vào ngữ cảnh AI để chọn hình đúng bộ phận.
- [x] Tự bật lời dẫn AI khi phiên bắt đầu; sau 60 giây im lặng tạo lời giới thiệu dựa trên sản phẩm đang chiếu, cách nhau tối thiểu 90 giây. Chỉ chạy khi catalog có sản phẩm và Gemini TTS sẵn sàng; người vận hành có thể tắt trong cài đặt thêm.
- [x] Nâng cấp trang điều khiển: preview trực tiếp `/display`, sản phẩm đang phát và media ưu tiên, nút đổi sản phẩm, ngày tự cập nhật, nhãn “mô phỏng”, chat thử được gắn nhãn rõ, và tăng cỡ chữ/trạng thái.
- [ ] Người dùng bổ sung ghi chú cụ thể cho media hiện có (ví dụ “cận cảnh khung bàn”, “mặt bàn”, “bảng điều khiển”), duyệt lại media/sản phẩm rồi kiểm tra chọn ảnh theo câu hỏi.
- [ ] Người dùng mở `/display`, thêm làm Browser Source 1080×1920; ghép Image Reaction và nguồn âm Chrome đã thử.
- [ ] Kiểm tra preview dọc, ảnh/video, giá, câu trả lời; xác nhận tiếng TTS ra đúng một lần và avatar chỉ phản ứng với nguồn AI.

### 7. Tích hợp công cụ đọc bình luận TikTok LIVE — adapter đã làm, chờ cài reader

- Người dùng đã xác minh quyền LIVE. Trên máy của mình, chọn phương thức TikTok hỗ trợ cho tài khoản để nhận luồng OBS và đăng nhập/chấp thuận quyền; không gửi thông tin đăng nhập hoặc stream key vào chat.
- Adapter hiện dùng TikFinity Desktop Event API cục bộ (`ws://127.0.0.1:21213/`); TikFinity phải chạy trên cùng máy và được người dùng nối tới LIVE.
- Luồng mục tiêu: comment TikTok → công cụ đọc comment → backend tra catalog đã duyệt và gọi AI → nội dung trả lời hiện trên dashboard display → TTS phát qua OBS → avatar phản ứng. Câu mơ hồ/lỗi/quota phải được giữ để người vận hành xử lý; cần nút dừng/tiếp quản.
- Bình luận chỉ được giữ trong bộ đệm RAM giới hạn; comment có nội dung được gửi tới Gemini (tối đa 5 câu/phút), email/điện thoại được ẩn và nickname không gửi. Câu đủ căn cứ từ catalog được tự hiện trên `/display` và đọc nếu Gemini TTS đang bật; câu mơ hồ/thiếu dữ liệu/lỗi/quota chuyển người vận hành. Câu hỏi mô phỏng vẫn chờ duyệt như trước.
- Hoàn tất khi comment thử đi vào đúng sản phẩm, AI tạo câu trả lời có căn cứ, câu trả lời/tiếng đọc hiện trên OBS và người vận hành dừng được luồng ngay.

#### Break task bước 7

- [ ] Người dùng xác định phương thức nhận OBS của tài khoản TikTok (TikTok LIVE Studio/stream key hoặc phương thức tài khoản đang được cấp) và cấu hình bí mật trực tiếp trên máy.
- [x] Chọn giao diện đọc comment: TikFinity Desktop Event API cục bộ; người dùng tự cài và kết nối tài khoản.
- [x] Xây adapter nhận `chat`, chuẩn hóa nội dung, bỏ event trùng, giới hạn hàng đợi RAM; không lưu bình luận vào DB.
- [x] Nối event vào API AI; câu trả lời đủ căn cứ tự hiện/đọc, câu mơ hồ, thiếu căn cứ, quota/lỗi vào hàng chờ.
- [ ] Người dùng cài/mở TikFinity Desktop cùng máy và kết nối tới LIVE; bấm **Kết nối reader** trên dashboard.
- [ ] Thử bình luận từ tài khoản xem khác; xác nhận câu đủ căn cứ tự hiện trên dashboard/OBS và đọc khi TTS bật; câu thiếu dữ liệu phải bàn giao.
- [ ] Phát câu được duyệt lên `/display` và TTS qua OBS; điều khiển dừng/tiếp quản và trạng thái kết nối.
- [ ] Kiểm tra đầu-cuối bằng comment thử trước khi mở phiên live thật.

### 8. Diễn tập có giám sát — cùng thực hiện

- Thử đúng/sai về giá, biến thể, tồn kho, giao hàng; câu hỏi ngoài catalog; comment spam/trùng; mất kết nối; quota; tắt AI/tiếp quản; và kiểm tra đầu ra OBS không lặp âm thanh.
- Câu hỏi thử trong dashboard vẫn cần người vận hành duyệt. Bình luận TikTok có kết quả từ dữ liệu duyệt được tự phản hồi bằng dashboard/TTS theo lựa chọn; câu không rõ phải bàn giao. Không phát Gemini TTS trên TikTok Shop LIVE cho tới khi có xác nhận chính sách phù hợp.
- Chỉ sau khi các tình huống này đạt yêu cầu mới dùng trong phiên live thật.

## Đầu việc đang mở

**Kiến trúc đã làm rõ theo người dùng:** dashboard có màn hình phát sóng `/display` được OBS lấy làm hình chính; trong OBS ghép thêm avatar Image Reaction. UI và adapter đọc comment đã có code; bước thực tế kế tiếp là cài TikFinity Desktop, nối tới LIVE, kiểm tra preview OBS và thử comment có giám sát. Phần nối OBS output với TikTok vẫn cần thao tác tài khoản/thiết bị của người dùng. Không gửi mật khẩu/API key/stream key qua chat.

**Lưu ý chính sách trước khi phát LIVE:** TikTok Shop Việt Nam yêu cầu giao tiếp nói thời gian thực và nêu AI-generated voices/âm thanh ghi sẵn là nội dung không được dùng trong LIVE. TTS chỉ thử nội bộ cho đến khi TikTok xác nhận rõ trường hợp trả lời comment bằng TTS phát sinh tức thời. API Gemini Free Tier có thể dùng nội dung gửi lên và đầu ra để cải thiện dịch vụ, đồng thời có thể cho người đánh giá xử lý; không gửi thông tin nhạy cảm/cá nhân. Trước khi dùng với comment khách thật cần loại bỏ dữ liệu nhận diện hoặc dùng paid tier phù hợp.

## Tra cứu catalog và tích hợp AI

- **Đã làm trong code:** form thông số dạng từng dòng, bí danh/từ khóa, FAQ cùng cách hỏi tương đương; API lưu và dựng chỉ mục cụm từ tiếng Việt; API tra cứu chỉ dùng sản phẩm/thông tin đã duyệt, không lấy demo hay bản nháp. Không tìm thấy một kết quả rõ ràng thì yêu cầu người vận hành xử lý.
- **Đã hoàn tất:** migration `003_ai_retrieval.sql` đã được áp dụng; năm sản phẩm đã được thêm và duyệt; adapter Gemini Free Tier đã được nối vào dashboard.
- **Đã xác nhận:** câu hỏi về kích thước mặt bàn nhận đúng thông tin; các trường hợp thiếu căn cứ đã được kiểm tra là bàn giao.
- **Đã xác nhận:** người dùng thử Gemini TTS; OBS bắt âm thanh Chrome/Edge và Image Reaction đổi ảnh theo tiếng đọc.
- **Đã làm trong dashboard/AI:** `/display` dọc 9:16; AI chọn product/media ID dựa trên ghi chú ảnh; câu hỏi nối tiếp có thể dùng sản phẩm đang trình chiếu làm ngữ cảnh; có chế độ tự dẫn khi im lặng 60 giây, bật/tắt được.
- **Tiếp theo:** gắn ghi chú vào các ảnh hiện có, duyệt lại; sau đó mở `/display` trong OBS và kiểm tra hình/tiếng. TikTok/comment-reader vẫn để sau phần này. TTS trên TikTok Shop LIVE cần được xác nhận phù hợp chính sách trước khi bật.
