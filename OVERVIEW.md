# AI Live Commerce: tổng quan dự án

Cập nhật ngày 16/12/2026.

## 1. Dự án làm gì

Trợ lý AI dẫn livestream TikTok bán hàng affiliate qua giỏ hàng, có người giám sát. AI giới thiệu sản phẩm, đọc bình luận, trả lời bằng tiếng Việt theo dữ liệu đã duyệt, đọc thành tiếng và mời khách bấm vào giỏ hàng.

## 2. Đánh giá hiện tại

**MVP chạy được, dùng để live thử có người trông. Chưa sẵn sàng để chạy lâu không người canh.**

## 3. Tính năng

| Nhóm | Có gì |
|---|---|
| Sản phẩm | Thêm, sửa, duyệt, lưu trữ; dán mô tả để AI tự điền; mục "Khách hay hỏi"; tải nhiều ảnh một lần, duyệt tất cả |
| Giới thiệu | Ba chế độ: liên tục, khi im lặng 60 giây, tắt; ghim một sản phẩm; nói theo số trong giỏ hàng; ba cách kể luân phiên |
| Trả lời | Bình luận TikTok đủ căn cứ được trả lời tự động; câu chốt đơn mời vào giỏ hàng; câu hỏi thử phải duyệt |
| Giới hạn gọi AI | 10 câu TikTok mỗi phút; câu dùng lại và câu chốt đơn không tính |
| Tiết kiệm token | Câu lặp lại và câu cùng ý (giá, bảo hành, màu, kích thước, chất liệu, ship, đổi trả, còn hàng) dùng lại câu trả lời trong 1 giờ |
| Phát sóng | Trang dọc 9:16 có avatar nhép miệng; giọng Hoài My / Nam Minh của Edge (miễn phí) hoặc Gemini TTS |
| An toàn vận hành | Tiếp quản, tắt AI; ẩn email và số điện thoại trước khi gửi AI; chặn yêu cầu ghi từ trang web lạ |

## 4. Kiến trúc

```
TikTok LIVE → TikFinity Desktop (ws://127.0.0.1:21213)
                    ↓
Dashboard (Edge) ⇄ NestJS API (127.0.0.1:3001) ⇄ PostgreSQL (cổng 5433)
     ↓ giọng đọc          ↓           ↘ Gemini
TikTok LIVE Studio ← /display?avatar=1
     ↓
TikTok LIVE  (giỏ hàng: thêm và ghim thủ công trên TikTok)
```

| Thư mục / file | Nội dung |
|---|---|
| `app/` | Dashboard và màn hình phát sóng; HTML, CSS, JavaScript thuần |
| `backend/` | API: sản phẩm, ảnh, trợ lý AI, giọng đọc, màn hình phát, đọc bình luận |
| `db/` | Docker Compose và SQL |
| `start.ps1` | Bật database, backend và dashboard bằng một lần chạy |

## 5. Cách chạy một phiên live

1. Mở Docker Desktop, chạy `start.ps1` (chuột phải → Run with PowerShell).
2. Trang **Sản phẩm**: kiểm tra giá, nhập số trong giỏ hàng.
3. Mở TikFinity Desktop, bấm **Kết nối reader** trên dashboard.
4. Trong TikTok LIVE Studio: thêm nguồn **Link** `http://127.0.0.1.nip.io:3001/display?avatar=1` và một nguồn camera, rồi bắt đầu live.
5. Dashboard: bấm **Bắt đầu phiên**, giữ tab mở trong suốt buổi.
6. Thêm và ghim sản phẩm trên TikTok, chọn cùng sản phẩm ở ô **Đang ghim trên TikTok**.

## 6. Kết quả kiểm tra ngày 16/12/2026

| Hạng mục | Kết quả |
|---|---|
| Build và kiểm tra cú pháp | Đạt |
| Trang, API, chặn nguồn lạ, kiểm tra đầu vào (server tạm) | Đạt, không lỗi |
| 44 ảnh/video của 6 sản phẩm | Tải được cả |
| Nhận dạng câu hỏi cùng ý | 19/19 |
| Vòng giới thiệu, ghim, bình luận chen ngang; tự điền form; tải nhiều ảnh | Đạt trên giả lập, chưa thử tay trên trình duyệt thật |
| Live thật: trả lời bình luận, người xem nghe tiếng, avatar | Đạt (người vận hành xác nhận) |

## 7. Chưa đạt hoặc chưa kiểm chứng

| Việc | Ghi chú |
|---|---|
| Live liên tục 1–2 tiếng | Chưa thử |
| Thêm và ghim giỏ hàng khi live bằng máy tính | Chưa làm được trên LIVE Studio; thử tại `https://shop.tiktok.com/streamer` |
| Thông tin "Khách hay hỏi" | 0/6 sản phẩm đã điền |
| `start.ps1` | Mới kiểm tra cú pháp, chưa chạy thật |
| Test tự động, sao lưu dữ liệu | Chưa làm, tạm hoãn |
| Ghép ý câu hỏi | Theo quy tắc; câu diễn đạt lạ vẫn gọi AI |

## 8. Rủi ro

- **Giọng AI trong LIVE có giỏ hàng:** nhiều nguồn bên thứ ba cho biết TikTok Shop hạn chế, có thể ảnh hưởng hoa hồng và tài khoản. Chưa đối chiếu với chính sách chính thức.
- **Gemini miễn phí:** có giới hạn lượt; nội dung gửi đi có thể được dùng để cải thiện dịch vụ.
- **Giá:** AI đọc theo giá trong dashboard, không tự cập nhật theo giỏ hàng.
- **Dữ liệu:** chỉ nằm trên máy này, chưa có bản sao lưu.

## 9. Việc tiếp theo

1. Điền "Khách hay hỏi" và số giỏ hàng cho các sản phẩm sẽ bán.
2. Xác định cách ghim sản phẩm khi live bằng máy tính.
3. Live thử 1–2 tiếng, ghi lại lỗi và câu hỏi còn tốn token.
4. Đổi sang model trả phí khi chạy thật.
