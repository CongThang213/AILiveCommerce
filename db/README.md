# PostgreSQL catalog

This is the first persistent catalog layer for the supervised live commerce MVP. PostgreSQL is bound to localhost only. The initial records are illustrative and marked `is_demo=true`, `approval_status='draft'`; an application must never use them as approved live facts.

## Start a local database

1. Copy `.env.example` to `.env` in this folder and change the password.
2. From this folder, run `docker compose up -d`.
3. Connect to `localhost:5432` using the values in `.env`.

The SQL under `init/` is applied automatically when Docker creates a new database volume. PostgreSQL's image only runs initialization files for an empty data directory. For schema changes after the first run, add a numbered migration and apply it with your migration runner; do not expect editing `001_catalog.sql` to update an existing database.

The product media migration `002_product_media.sql` was added after the current database was initialized. Apply it once from this folder:

```powershell
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/002_product_media.sql'
```

It adds media metadata only; uploaded image/video files are stored locally under `backend/uploads/products/` by the API, not inside PostgreSQL.

To reset the local database and discard its data, run `docker compose down -v` from this folder. This is destructive.

## Catalog model

- `shops`, `products`: shop-owned product facts, price, shipping details and review/verification state.
- `product_variants`, `inventory`: per-variant attributes and stock. Available quantity is `quantity_on_hand - quantity_reserved`.
- `product_faq`: operator-approved answers for common product questions.
- `product_live_offers`: time-bounded live prices/promotions with an approval record.
- `catalog_audit_log`: who created, changed, approved or archived catalog facts.

The future API should select only approved, verified, non-demo products and FAQs for AI context, and should hand off when facts are missing or stale. Keep all prices and stock updates timestamped; never infer them from text descriptions.

## Current application boundary

The browser dashboard uses the local API and PostgreSQL for catalog records. Product media files are kept locally under `backend/uploads/products/`. Insert real shop data only after the operator verifies it.

## Structured facts, keyword search and FAQs (migration 003)

The catalog form stores technical specifications as individual facts, product aliases/keywords, and FAQ pairs. Text fields have generous per-field limits; the API accepts JSON requests up to 10 MB. There is no fixed FAQ count, so keep each answer focused and use alternate-question terms for paraphrases. Approved data is indexed as normalized Vietnamese phrases and short word groups. `GET /api/catalog/search?shop=demo-shop&q=...` retrieves only approved, non-demo products and only the matching approved facts/FAQs, keeping each AI context focused. If it cannot identify one clear product, it returns `requiresHuman=true` so the operator can handle the question.

The AI retrieval schema is `init/003_ai_retrieval.sql`. Apply it once from this folder after the API code has been updated:

```powershell
docker compose exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /docker-entrypoint-initdb.d/003_ai_retrieval.sql'
```

Then restart the API from `backend` with `npm run start:dev` and reload the dashboard. Edits to a product or its stock return it to draft status; review all factual fields, approve its image, then approve the product before it is available to retrieval.
