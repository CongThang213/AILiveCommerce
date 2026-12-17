CREATE TABLE IF NOT EXISTS product_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  media_type text NOT NULL CHECK (media_type IN ('image', 'video')),
  storage_key text NOT NULL UNIQUE,
  public_path text NOT NULL,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  alt_text text,
  caption text,
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  is_primary boolean NOT NULL DEFAULT false,
  approval_status text NOT NULL DEFAULT 'draft'
    CHECK (approval_status IN ('draft', 'approved', 'archived')),
  approved_at timestamptz,
  approved_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (media_type <> 'video' OR is_primary = false),
  CHECK (approval_status <> 'approved' OR (approved_at IS NOT NULL AND approved_by IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS product_media_product_status_idx ON product_media(product_id, approval_status, position);
CREATE UNIQUE INDEX IF NOT EXISTS product_media_primary_image_unique
  ON product_media(product_id) WHERE is_primary = true AND approval_status <> 'archived';
