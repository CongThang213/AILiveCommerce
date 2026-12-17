# Chia việc hoàn thiện MVP

Lập ngày 15/12/2026. Bối cảnh xem ở [OVERVIEW.md](OVERVIEW.md).

**Bạn** = người vận hành (tài khoản, thiết bị, xác minh thông tin). **Claude** = viết code và tài liệu trong repo.

## Ưu tiên hiện tại: chạy thử cho mượt

- Dùng Gemini Free để thử; chạy ổn rồi mới đổi sang key trả phí.
- Ghi chú ảnh (B1) để sau.
- Thử độ mượt bằng cách ghi hình trong OBS trước khi đưa lên TikTok.
- Câu hỏi giọng AI trên Shop LIVE (A1) vẫn chưa được giải quyết; cần chốt trước khi live bán hàng thật.

## Đợt A: Chốt trước (ảnh hưởng cách làm các đợt sau)

| ID | Việc | Ai làm | Xong khi |
|---|---|---|---|
| A1 | Xác nhận với TikTok: trả lời bình luận bằng giọng AI trong Shop LIVE có được phép không | Bạn | Có câu trả lời rõ; nếu không được, chuyển sang AI gợi ý và người thật đọc |
| A2 | Đọc điều khoản và cân nhắc rủi ro tài khoản khi dùng TikFinity | Bạn | Quyết định dùng hay không |
| A3 | Đưa dự án vào git, loại `.env`, `uploads/`, `obs-studio/`, `TikTok LIVE Studio/` | Claude | Có commit đầu tiên, không chứa bí mật |

## Đợt B: Dữ liệu sản phẩm (làm được ngay)

| ID | Việc | Ai làm | Xong khi |
|---|---|---|---|
| B1 | Ghi chú nội dung cho ảnh/video (hiện 1/37) | Bạn | Mỗi ảnh có ghi chú bộ phận hoặc góc chụp |
| B2 | Cập nhật tồn kho ghế Epione và áo khoác Daily Wear (đang 0), hoặc xác nhận đã hết hàng | Bạn | Tồn kho khớp thực tế |
| B3 | Bổ sung thời gian giao hàng cho 5 sản phẩm | Bạn | Đủ số ngày tối thiểu và tối đa |
| B4 | Duyệt lại ảnh, rồi duyệt lại sản phẩm (sau B1–B3) | Bạn | 5 sản phẩm ở trạng thái đã duyệt |

## Đợt C: Hoàn thiện code (làm song song với đợt B)

| ID | Việc | Ai làm | Xong khi |
|---|---|---|---|
| C1 ✅ | Tiếp quản hoặc tắt AI thì xóa câu trả lời đang hiện trên `/display` | Claude | Bấm nút là câu trả lời biến mất, sản phẩm vẫn còn |
| C2 | Chặn sửa hoặc duyệt sản phẩm đã lưu trữ (hiện API cho phép, làm sản phẩm sống lại) | Claude | API trả lỗi |
| C3 | Test tự động: tra cứu sản phẩm, ẩn email/số điện thoại, điều kiện duyệt, chặn origin lạ | Claude | Một lệnh `npm test` chạy đạt |
| C4 | Sửa cổng trong `db/README.md`, cập nhật `PLAN.md` | Claude | Tài liệu khớp cấu hình thật |

## Đợt D: Ghép OBS và bình luận (sau đợt B)

| ID | Việc | Ai làm | Xong khi |
|---|---|---|---|
| D1 | Thêm `/display` làm Browser Source 1080×1920, ghép avatar | Bạn, Claude chỉnh bố cục | Preview hiện đúng ảnh, tên, giá |
| D2 | Bắt tiếng Chrome/Edge bằng Application Audio Capture | Bạn | Tiếng ra đúng một lần, avatar chỉ phản ứng với tiếng AI |
| D3 | Cài TikFinity Desktop, nối LIVE, bấm **Kết nối reader** (sau A2) | Bạn | Bình luận thử hiện trên dashboard |
| D4 | Nối đầu ra OBS với TikTok theo phương thức tài khoản được cấp | Bạn | TikTok nhận được hình và tiếng |

## Đợt E: Diễn tập và nghiệm thu (sau đợt C và D)

| ID | Việc | Ai làm | Xong khi |
|---|---|---|---|
| E1 | Soạn kịch bản thử: giá, tồn kho, giao hàng, ngoài phạm vi, spam, trùng, mất mạng, hết quota | Claude | Có bảng câu hỏi và kết quả mong đợi |
| E2 | Chạy diễn tập có giám sát theo kịch bản | Bạn, Claude sửa lỗi | Không có câu trả lời sai giá hoặc tồn kho; dừng được ngay |
| E3 | Quyết định mở phiên live thật (cần A1) | Bạn | Các tiêu chí nghiệm thu trong kế hoạch đều đạt |
