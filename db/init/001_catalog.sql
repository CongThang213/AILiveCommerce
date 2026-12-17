CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS shops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  currency char(3) NOT NULL DEFAULT 'VND',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES shops(id),
  sku text,
  slug text NOT NULL,
  name text NOT NULL,
  category text,
  short_description text,
  selling_points text[] NOT NULL DEFAULT '{}',
  materials text,
  dimensions text,
  usage_instructions text,
  care_instructions text,
  currency char(3) NOT NULL DEFAULT 'VND',
  list_price numeric(14, 2) CHECK (list_price IS NULL OR list_price >= 0),
  live_price numeric(14, 2) CHECK (live_price IS NULL OR live_price >= 0),
  shipping_min_days integer CHECK (shipping_min_days IS NULL OR shipping_min_days >= 0),
  shipping_max_days integer CHECK (shipping_max_days IS NULL OR shipping_max_days >= 0),
  shipping_fee numeric(14, 2) CHECK (shipping_fee IS NULL OR shipping_fee >= 0),
  shipping_note text,
  approval_status text NOT NULL DEFAULT 'draft'
    CHECK (approval_status IN ('draft', 'approved', 'archived')),
  approved_at timestamptz,
  approved_by text,
  verified_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, slug),
  CHECK (shipping_min_days IS NULL OR shipping_max_days IS NULL OR shipping_max_days >= shipping_min_days),
  CHECK (approval_status <> 'approved' OR (approved_at IS NOT NULL AND approved_by IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS products_shop_sku_unique
  ON products(shop_id, sku) WHERE sku IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_shop_status_idx ON products(shop_id, approval_status);

CREATE TABLE IF NOT EXISTS product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku text,
  name text NOT NULL DEFAULT 'Mặc định',
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  price_override numeric(14, 2) CHECK (price_override IS NULL OR price_override >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, sku)
);

CREATE TABLE IF NOT EXISTS inventory (
  variant_id uuid PRIMARY KEY REFERENCES product_variants(id) ON DELETE CASCADE,
  quantity_on_hand integer NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  quantity_reserved integer NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (quantity_reserved <= quantity_on_hand)
);

CREATE TABLE IF NOT EXISTS product_faq (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  question text NOT NULL,
  approved_answer text NOT NULL,
  approval_status text NOT NULL DEFAULT 'draft'
    CHECK (approval_status IN ('draft', 'approved', 'archived')),
  approved_at timestamptz,
  approved_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approval_status <> 'approved' OR (approved_at IS NOT NULL AND approved_by IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS product_faq_approved_idx ON product_faq(product_id, approval_status);

CREATE TABLE IF NOT EXISTS product_live_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES product_variants(id) ON DELETE CASCADE,
  live_price numeric(14, 2) NOT NULL CHECK (live_price >= 0),
  description text NOT NULL,
  starts_at timestamptz,
  ends_at timestamptz,
  approval_status text NOT NULL DEFAULT 'draft'
    CHECK (approval_status IN ('draft', 'approved', 'archived')),
  approved_at timestamptz,
  approved_by text,
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at),
  CHECK (approval_status <> 'approved' OR (approved_at IS NOT NULL AND approved_by IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS catalog_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES shops(id),
  product_id uuid REFERENCES products(id) ON DELETE SET NULL,
  actor text NOT NULL,
  action text NOT NULL CHECK (action IN ('created', 'updated', 'approved', 'archived')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS catalog_audit_shop_created_idx ON catalog_audit_log(shop_id, created_at DESC);

INSERT INTO shops (slug, name)
VALUES ('demo-shop', 'Cửa hàng dùng thử')
ON CONFLICT (slug) DO NOTHING;

-- Clearly marked illustrative records. They are drafts and cannot be used as approved live facts.
INSERT INTO products (shop_id, sku, slug, name, category, short_description, materials, list_price, live_price, approval_status, is_demo)
SELECT s.id, p.sku, p.slug, p.name, p.category, p.description, p.materials, p.price, p.price, 'draft', true
FROM shops s
CROSS JOIN (VALUES
  ('DEMO-001', 'binh-giu-nhiet-moc', 'Bình giữ nhiệt Mộc', 'Đồ gia dụng', 'Dữ liệu minh họa — cần cửa hàng xác minh.', 'Chưa xác minh', 189000::numeric),
  ('DEMO-002', 'tui-tote-canvas-daily', 'Túi tote Canvas Daily', 'Phụ kiện', 'Dữ liệu minh họa — cần cửa hàng xác minh.', 'Chưa xác minh', 129000::numeric),
  ('DEMO-003', 'den-ban-lumi-mini', 'Đèn bàn Lumi Mini', 'Đồ gia dụng', 'Dữ liệu minh họa — cần cửa hàng xác minh.', 'Chưa xác minh', 245000::numeric),
  ('DEMO-004', 'so-tay-cham-bi', 'Sổ tay Chấm Bi', 'Văn phòng phẩm', 'Dữ liệu minh họa — cần cửa hàng xác minh.', 'Chưa xác minh', 79000::numeric),
  ('DEMO-005', 'coc-gom-may', 'Cốc gốm Mây', 'Đồ gia dụng', 'Dữ liệu minh họa — cần cửa hàng xác minh.', 'Chưa xác minh', 159000::numeric)
) AS p(sku, slug, name, category, description, materials, price)
WHERE s.slug = 'demo-shop'
ON CONFLICT (shop_id, slug) DO NOTHING;

INSERT INTO product_variants (product_id, sku, name, attributes)
SELECT p.id, p.sku || '-DEFAULT', 'Mặc định', '{}'::jsonb
FROM products p
JOIN shops s ON s.id = p.shop_id
WHERE s.slug = 'demo-shop' AND p.is_demo
ON CONFLICT (product_id, sku) DO NOTHING;

INSERT INTO inventory (variant_id, quantity_on_hand)
SELECT v.id, CASE p.sku
  WHEN 'DEMO-001' THEN 18 WHEN 'DEMO-002' THEN 24 WHEN 'DEMO-003' THEN 9
  WHEN 'DEMO-004' THEN 32 ELSE 0 END
FROM product_variants v
JOIN products p ON p.id = v.product_id
WHERE p.is_demo
ON CONFLICT (variant_id) DO NOTHING;
