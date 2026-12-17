CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS search_aliases text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS search_keywords text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS product_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES product_variants(id) ON DELETE CASCADE,
  fact_key text NOT NULL,
  label text NOT NULL,
  value_text text NOT NULL,
  unit text,
  search_terms text[] NOT NULL DEFAULT '{}',
  source text,
  approval_status text NOT NULL DEFAULT 'draft'
    CHECK (approval_status IN ('draft', 'approved', 'archived')),
  verified_at timestamptz,
  approved_at timestamptz,
  approved_by text,
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approval_status <> 'approved' OR (approved_at IS NOT NULL AND approved_by IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS product_facts_product_status_idx ON product_facts(product_id, approval_status, position);
CREATE INDEX IF NOT EXISTS product_facts_search_terms_gin ON product_facts USING gin(search_terms);

ALTER TABLE product_faq
  ADD COLUMN IF NOT EXISTS search_terms text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz;
CREATE INDEX IF NOT EXISTS product_faq_search_terms_gin ON product_faq USING gin(search_terms);

CREATE TABLE IF NOT EXISTS product_search_terms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  fact_id uuid REFERENCES product_facts(id) ON DELETE CASCADE,
  faq_id uuid REFERENCES product_faq(id) ON DELETE CASCADE,
  term_type text NOT NULL CHECK (term_type IN ('name', 'sku', 'category', 'alias', 'keyword', 'variant', 'fact', 'faq')),
  term text NOT NULL,
  normalized_term text NOT NULL,
  CHECK (
    (term_type IN ('name', 'sku', 'category', 'alias', 'keyword', 'variant') AND fact_id IS NULL AND faq_id IS NULL) OR
    (term_type = 'fact' AND fact_id IS NOT NULL AND faq_id IS NULL) OR
    (term_type = 'faq' AND faq_id IS NOT NULL AND fact_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS product_search_terms_product_idx ON product_search_terms(product_id, term_type);
CREATE INDEX IF NOT EXISTS product_search_terms_exact_idx ON product_search_terms(normalized_term);
CREATE INDEX IF NOT EXISTS product_search_terms_normalized_gin ON product_search_terms USING gin(normalized_term gin_trgm_ops);
CREATE UNIQUE INDEX IF NOT EXISTS product_search_term_product_uq ON product_search_terms(product_id,term_type,normalized_term) WHERE fact_id IS NULL AND faq_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS product_search_term_fact_uq ON product_search_terms(product_id,fact_id,term_type,normalized_term) WHERE fact_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS product_search_term_faq_uq ON product_search_terms(product_id,faq_id,term_type,normalized_term) WHERE faq_id IS NOT NULL;

-- Build initial exact-match terms from existing catalog records. Demo/unapproved rows remain non-searchable
-- because the API filters their approval state when retrieval runs.
INSERT INTO product_search_terms (product_id, term_type, term, normalized_term)
SELECT p.id, kind, term, lower(regexp_replace(replace(unaccent(term), 'đ', 'd'), '[^[:alnum:]]+', ' ', 'g'))
FROM products p
CROSS JOIN LATERAL (
  SELECT 'name'::text AS kind, p.name AS term
  UNION ALL SELECT 'sku', coalesce(p.sku, '')
  UNION ALL SELECT 'category', coalesce(p.category, '')
  UNION ALL SELECT 'alias', unnest(p.search_aliases)
  UNION ALL SELECT 'keyword', unnest(p.search_keywords)
) AS terms
WHERE btrim(term) <> ''
ON CONFLICT DO NOTHING;

INSERT INTO product_search_terms (product_id, fact_id, term_type, term, normalized_term)
SELECT f.product_id, f.id, 'fact', term, lower(regexp_replace(replace(unaccent(term), 'đ', 'd'), '[^[:alnum:]]+', ' ', 'g'))
FROM product_facts f
CROSS JOIN LATERAL unnest(ARRAY[f.label, f.value_text] || f.search_terms) AS term
WHERE btrim(term) <> ''
ON CONFLICT DO NOTHING;

INSERT INTO product_search_terms (product_id, faq_id, term_type, term, normalized_term)
SELECT f.product_id, f.id, 'faq', term, lower(regexp_replace(replace(unaccent(term), 'đ', 'd'), '[^[:alnum:]]+', ' ', 'g'))
FROM product_faq f
CROSS JOIN LATERAL unnest(ARRAY[f.question] || f.search_terms) AS term
WHERE btrim(term) <> ''
ON CONFLICT DO NOTHING;
