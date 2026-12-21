# AI Live Commerce

Trợ lý AI dẫn livestream TikTok bán hàng: tự giới thiệu sản phẩm, đọc bình luận và trả lời bằng tiếng Việt theo dữ liệu sản phẩm đã duyệt, có người vận hành giám sát.

Chi tiết tính năng và logic: [OVERVIEW.md](OVERVIEW.md).

## Công nghệ

NestJS (TypeScript), PostgreSQL (Docker), HTML/CSS/JavaScript thuần, Gemini API, WebSocket (TikFinity Desktop).

## Cài đặt

Cần Node.js 20+, Docker Desktop và khóa Gemini API.

```powershell
git clone https://github.com/CongThang213/AILiveCommerce.git
cd AILiveCommerce

copy db\.env.example db\.env            # đổi POSTGRES_PASSWORD
copy backend\.env.example backend\.env  # điền GEMINI_API_KEY

cd backend
npm install
```

## Chạy

Bật Docker Desktop, rồi chuột phải `start.ps1` → **Run with PowerShell**. Hoặc chạy tay:

```powershell
cd db
docker compose up -d
cd ..\backend
npm run build
npm start
```

- Dashboard: http://127.0.0.1:3001/
- Màn hình phát sóng: http://127.0.0.1:3001/display?avatar=1

Nên dùng trình duyệt Microsoft Edge để có giọng đọc tiếng Việt miễn phí.

## Lưu ý

- Không đưa file `.env` lên Git.
- Chưa có test tự động.
