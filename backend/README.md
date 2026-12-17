# Local catalog API

NestJS API for the PostgreSQL catalog. It binds to `127.0.0.1` only. It reads database settings from `../db/.env`; `POSTGRES_PORT` must match the host port mapping (for the current setup, `5433`). Do not commit or share `.env`.

## Start

With PostgreSQL already healthy, open a second PowerShell terminal:

```powershell
cd "D:\AI LIVE COMMERCE\backend"
npm install
npm run start:dev
```

Health endpoint: `http://127.0.0.1:3001/api/health`.
Dashboard: `http://127.0.0.1:3001/` (served by the local API, same origin as the catalog endpoints).

To verify it locally, keep the API running and open a second PowerShell terminal:

```powershell
Invoke-RestMethod http://127.0.0.1:3001/api/health
```

Expected result: `status = ok`, `database = connected`.

## Initial endpoints

- `GET /api/catalog/products?shop=demo-shop` — products with variants, stock and FAQs.
- `GET /api/live-display/state` — current product and approved response shown by the OBS display page.
- `GET /api/tiktok-bridge/status`, `POST /api/tiktok-bridge/connect`, `POST /api/tiktok-bridge/disconnect` — manually control the local TikFinity Desktop Event API reader.
- `GET /api/tiktok-bridge/events?after=0` — bounded, in-memory queue of normalized `chat` events; comments are not written to the catalog database.
- `POST /api/live-display/product`, `/answer`, `/clear` — choose an approved product, publish an approved response, or clear the display. This local demo state is in memory and resets when the backend restarts.
- `POST /api/assistant/engagement` — create a short fact-grounded host line for an approved product during a quiet period.
- `POST /api/catalog/products` — create a draft product; may include a `variants` array.
- `PATCH /api/catalog/products/:id` — edit product facts; always resets approval to draft.
- `POST /api/catalog/products/:id/approve` — approve after checking facts, price, variant and inventory; requires `{ "approvedBy": "operator" }`.
- `POST /api/catalog/products/:id/archive` — archive a product and record the operator.
- `POST /api/catalog/products/:id/variants` — add variant and inventory; product returns to draft.
- `PATCH /api/catalog/variants/:id/stock` — update quantity; product returns to draft.
- `POST /api/catalog/products/:id/faqs` and `POST /api/catalog/faqs/:id/approve` — create and approve FAQ answers.
- `POST /api/catalog/products/:id/media` — upload one image/video file as multipart field `file` (JPEG/PNG/WebP/GIF, MP4/WebM/MOV; up to 250 MB).
- `POST /api/catalog/media/:id/approve` and `/archive` — review a media asset.
- `PATCH /api/catalog/media/:id` — edit an asset's visual notes; editing returns the media and product to draft for review.
- `GET /media/:filename` — serve a locally stored asset.

Apply `db/init/002_product_media.sql` to the already-running database before using the updated catalog API. Files are stored under `backend/uploads/products/` and ignored by Git; keep a separate backup if you add real product media. The API requires at least one approved image before approving a product. Videos are optional.

The API refuses to approve demo rows or products without a verified list price, at least one active variant with inventory, and one approved image. It has no user authentication yet and is intended for local development only. The dashboard connects to this API on the same local origin.

## AI draft replies (free demo)

Copy `.env.example` to `.env` in this directory and set `GEMINI_API_KEY` using a key created in Google AI Studio with the free tier. Keep the key in this local file; never paste it into chat or commit it. The configured model defaults to `gemini-3.5-flash-lite`. Do not enable billing or configure a paid fallback for the demo. Free-tier quotas are project/model dependent; quota or provider errors are handed to the operator.

The dashboard sends a question to `POST /api/assistant/draft`. The API retrieves an approved product and relevant approved facts/FAQs from the local catalog, then requests a short Vietnamese answer. Simulated dashboard questions stay in the operator approval queue. TikTok comments with sufficient approved product context are automatically published to `/display` and read if TTS is enabled; ambiguity, missing evidence, model failures, and quota errors are handed to the operator. The customer's display name is not sent, email/phone patterns in the question are redacted, and prompts are not logged.

Google's free-tier terms currently state that submitted content may be used to improve its products. For this demo, use product information suitable for external processing and synthetic/sample questions only; revisit provider terms and data handling before using real viewer comments. See [Gemini API pricing and tiers](https://ai.google.dev/gemini-api/docs/pricing) and [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits).

## TikTok LIVE comments (TikFinity Desktop)

The local bridge connects to TikFinity Desktop's Event API at `ws://127.0.0.1:21213/`. Install/run TikFinity Desktop on the same Windows PC and connect the active LIVE there; then press **Kết nối reader** in the dashboard. This connection only confirms the local WebSocket is reachable, not that TikTok LIVE is active. The bridge accepts `chat` events, normalizes them into a bounded in-memory queue, and does not store comments in PostgreSQL or log comment text/nicknames. The dashboard polls events while the supervised session is running.

Comments with meaningful text are sent to the assistant at up to five per minute. Email/phone patterns are redacted, nickname is not sent, and the AI switch is user-controlled. A supported answer is automatically published to `/display` and read when TTS is enabled. The adapter does not post text replies into TikTok chat. Gemini Free Tier may use submitted content to improve products. TikTok Shop's current LIVE guidance prohibits AI-generated voices, so TTS is for internal testing unless TikTok confirms the intended use is allowed. The adapter uses TikFinity's documented local Event API and does not automate TikTok login or handle credentials. See [TikFinity Event API](https://tikfinity.zerody.one/tiktok/dapi).

## Vietnamese speech (Gemini Free Tier)

The dashboard uses the existing `GEMINI_API_KEY` to synthesize approved replies as Vietnamese WAV audio; no Windows voice pack or extra key is required. The default TTS model is `gemini-3.8-flash-lite-tts`. The operator can preview and select among six prebuilt voices in the dashboard. Audio is generated only when preview is clicked or an approved reply is read. Free-tier quota and provider availability apply; generation errors never fall back to an English system voice. Google currently lists free input/output for Gemini 3.8 Flash-Lite TTS, and states that free-tier submitted content may be used to improve products. [Pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Speech generation](https://ai.google.dev/gemini-api/docs/speech-generation)
