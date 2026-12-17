import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';

const requiredText = (value: unknown, label: string, max = 500) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) {
    throw new BadRequestException(`${label} is required (maximum ${max} characters)`);
  }
  return value.trim();
};
const optionalText = (value: unknown, label: string, max = 1000): string | null => {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length > max) {
    throw new BadRequestException(`${label} must be text (maximum ${max} characters)`);
  }
  return value.trim();
};
const optionalMoney = (value: unknown, label: string): number | null => {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new BadRequestException(`${label} must be a non-negative number`);
  return number;
};
const stringArray = (value: unknown, label: string, maxItems = 500, maxLength = 250): string[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > maxItems) throw new BadRequestException(`${label} must be an array with at most ${maxItems} items`);
  return [...new Set(value.map((item) => requiredText(item, label, maxLength)))];
};
const normalizeSearchText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLocaleLowerCase('vi').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
const searchNgrams = (value: string) => {
  const stop = new Set(['co', 'khong', 'shop', 'san', 'pham', 'bao', 'nhieu', 'la', 'cua', 'toi', 'minh', 'hoi', 'cho', 'nay', 'kia', 'nay', 'the', 'nao', 'giup', 'voi', 'ah', 'a', 'oi', 'gia', 'con', 'hang', 'mua', 'loai', 'nao', 'bao', 'nhieu']);
  const tokens = normalizeSearchText(value).split(' ').filter((token) => token.length >= 2 && !stop.has(token));
  const grams = new Set<string>();
  for (let size = 1; size <= Math.min(4, tokens.length); size++) {
    for (let start = 0; start + size <= tokens.length; start++) grams.add(tokens.slice(start, start + size).join(' '));
  }
  return [...grams].slice(0, 80);
};
const safeSlug = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
const mapConflict = (error: unknown): never => {
  if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
    throw new ConflictException('SKU or product slug already exists in this shop');
  }
  throw error;
};

@Injectable()
export class CatalogService {
  constructor(private readonly db: DatabaseService) {}

  async listProducts(shopSlug: string) {
    const shop = await this.db.query<{ id: string }>('SELECT id FROM shops WHERE slug = $1', [shopSlug]);
    if (!shop.rowCount) throw new NotFoundException('Shop not found');
    const result = await this.db.query(
      `SELECT p.*,
        COALESCE((SELECT json_agg(json_build_object(
          'id', v.id, 'sku', v.sku, 'name', v.name, 'attributes', v.attributes,
          'priceOverride', v.price_override, 'active', v.active,
          'quantityOnHand', i.quantity_on_hand, 'quantityReserved', i.quantity_reserved,
          'availableQuantity', i.quantity_on_hand - i.quantity_reserved,
          'stockUpdatedAt', i.updated_at
        ) ORDER BY v.created_at) FROM product_variants v
          LEFT JOIN inventory i ON i.variant_id = v.id WHERE v.product_id = p.id), '[]'::json) AS variants,
        COALESCE((SELECT json_agg(json_build_object(
          'id', f.id, 'question', f.question, 'approvedAnswer', f.approved_answer,
           'searchTerms', f.search_terms, 'source', f.source,
           'approvalStatus', f.approval_status, 'verifiedAt', f.verified_at, 'updatedAt', f.updated_at
        ) ORDER BY f.updated_at DESC) FROM product_faq f WHERE f.product_id = p.id), '[]'::json) AS faqs
         ,COALESCE((SELECT json_agg(json_build_object(
           'id', f.id, 'variantId', f.variant_id, 'factKey', f.fact_key, 'label', f.label,
           'value', f.value_text, 'unit', f.unit, 'searchTerms', f.search_terms, 'source', f.source,
           'approvalStatus', f.approval_status, 'position', f.position
         ) ORDER BY f.position, f.label) FROM product_facts f WHERE f.product_id=p.id AND f.approval_status <> 'archived'), '[]'::json) AS facts,
         COALESCE((SELECT json_agg(json_build_object(
          'id', m.id, 'mediaType', m.media_type, 'path', m.public_path,
          'originalFilename', m.original_filename, 'mimeType', m.mime_type,
          'altText', m.alt_text, 'caption', m.caption, 'position', m.position,
          'isPrimary', m.is_primary, 'approvalStatus', m.approval_status,
          'sizeBytes', m.size_bytes
        ) ORDER BY m.is_primary DESC, m.position, m.created_at) FROM product_media m
          WHERE m.product_id=p.id AND m.approval_status <> 'archived'), '[]'::json) AS media
       FROM products p WHERE p.shop_id = $1 AND p.approval_status <> 'archived' ORDER BY p.created_at, p.name`,
      [shop.rows[0].id],
    );
    return result.rows;
  }

  async search(shopSlug: string, rawQuery: string) {
    if (!rawQuery?.trim()) throw new BadRequestException('q is required');
    const terms = searchNgrams(rawQuery);
    if (!terms.length) return { query: rawQuery, results: [], requiresHuman: true, reason: 'no_search_terms' };
    const shop = await this.db.query<{ id: string }>('SELECT id FROM shops WHERE slug=$1', [shopSlug]);
    if (!shop.rowCount) throw new NotFoundException('Shop not found');
    const matches = await this.db.query<{ product_id: string; score: number; matched_terms: unknown[]; matched_fact_ids: string[]; matched_faq_ids: string[] }>(
      `SELECT p.id AS product_id,
        max(CASE s.term_type WHEN 'name' THEN 1.00 WHEN 'sku' THEN 1.00 WHEN 'alias' THEN 0.99
          WHEN 'variant' THEN 0.98 WHEN 'faq' THEN 0.96 WHEN 'keyword' THEN 0.94
          WHEN 'category' THEN 0.90 ELSE 0.86 END) AS score,
        json_agg(DISTINCT jsonb_build_object('term',s.term,'type',s.term_type,'factId',s.fact_id,'faqId',s.faq_id)) AS matched_terms,
        COALESCE(array_agg(DISTINCT s.fact_id) FILTER (WHERE s.fact_id IS NOT NULL), '{}') AS matched_fact_ids,
        COALESCE(array_agg(DISTINCT s.faq_id) FILTER (WHERE s.faq_id IS NOT NULL), '{}') AS matched_faq_ids
       FROM product_search_terms s
       JOIN products p ON p.id=s.product_id
       LEFT JOIN product_facts f ON f.id=s.fact_id
       LEFT JOIN product_faq q ON q.id=s.faq_id
       WHERE p.shop_id=$1 AND p.approval_status='approved' AND p.is_demo=false
         AND s.normalized_term=ANY($2::text[])
         AND (s.term_type <> 'fact' OR f.approval_status='approved')
         AND (s.term_type <> 'faq' OR q.approval_status='approved')
       GROUP BY p.id ORDER BY score DESC LIMIT 6`, [shop.rows[0].id, terms]);
    if (!matches.rowCount) return { query: rawQuery, normalizedTerms: terms, results: [], requiresHuman: true, reason: 'no_approved_match' };
    const ids = matches.rows.map((row) => row.product_id);
    const factIds = [...new Set(matches.rows.flatMap((row) => row.matched_fact_ids || []))];
    const faqIds = [...new Set(matches.rows.flatMap((row) => row.matched_faq_ids || []))];
    const details = await this.db.query(
      `SELECT p.id,p.name,p.sku,p.category,p.currency,p.list_price,p.live_price,p.verified_at,
        p.short_description,p.selling_points,p.materials,p.dimensions,p.usage_instructions,p.care_instructions,
        p.shipping_min_days,p.shipping_max_days,p.shipping_fee,p.shipping_note,
        COALESCE((SELECT json_agg(json_build_object('id',f.id,'label',f.label,'value',f.value_text,'unit',f.unit,'factKey',f.fact_key,'searchTerms',f.search_terms,'source',f.source,'verifiedAt',f.verified_at) ORDER BY f.position,f.label)
          FROM product_facts f WHERE f.product_id=p.id AND f.approval_status='approved' AND f.id=ANY($2::uuid[])),'[]'::json) AS facts,
        COALESCE((SELECT json_agg(json_build_object('id',q.id,'question',q.question,'answer',q.approved_answer,'searchTerms',q.search_terms,'source',q.source,'verifiedAt',q.verified_at) ORDER BY q.updated_at DESC)
          FROM product_faq q WHERE q.product_id=p.id AND q.approval_status='approved' AND q.id=ANY($3::uuid[])),'[]'::json) AS faqs,
        COALESCE((SELECT json_agg(json_build_object('id',m.id,'mediaType',m.media_type,'path',m.public_path,'altText',m.alt_text,'caption',m.caption,'isPrimary',m.is_primary) ORDER BY m.is_primary DESC,m.position,m.created_at)
          FROM product_media m WHERE m.product_id=p.id AND m.approval_status='approved'),'[]'::json) AS media,
        COALESCE((SELECT json_agg(json_build_object('id',v.id,'name',v.name,'sku',v.sku,'attributes',v.attributes,
          'price',coalesce(v.price_override,p.live_price,p.list_price),'availableQuantity',i.quantity_on_hand-i.quantity_reserved,'stockUpdatedAt',i.updated_at) ORDER BY v.name)
          FROM product_variants v JOIN inventory i ON i.variant_id=v.id WHERE v.product_id=p.id AND v.active),'[]'::json) AS variants,
        (SELECT max(i.updated_at) FROM inventory i JOIN product_variants v ON v.id=i.variant_id WHERE v.product_id=p.id AND v.active) AS inventory_updated_at
       FROM products p WHERE p.id=ANY($1::uuid[])`, [ids, factIds, faqIds]);
    const byId = new Map(details.rows.map((row) => [row.id, row]));
    const results = matches.rows.map((match) => ({ ...byId.get(match.product_id), score: Number(match.score), matchedTerms: match.matched_terms }));
    const normalizedQuery = normalizeSearchText(rawQuery);
    const isExplicitMatch = (result: (typeof results)[number]) => {
      const explicitTerm = (result.matchedTerms as Array<{ term?: string; type?: string }> | undefined)?.some((match) => {
        if (!match.term || !['name', 'sku', 'alias', 'variant', 'faq'].includes(match.type || '')) return false;
        const normalizedTerm = normalizeSearchText(match.term);
        return normalizedTerm.length >= 4 && normalizedQuery.includes(normalizedTerm);
      }) || false;
      const exactApprovedFaq = ((result as { faqs?: Array<{ question?: string }> }).faqs)?.some(
        (faq) => faq.question && normalizeSearchText(faq.question) === normalizedQuery,
      ) || false;
      return explicitTerm || exactApprovedFaq;
    };
    const rankedResults = results.sort((left, right) => Number(isExplicitMatch(right)) - Number(isExplicitMatch(left)) || right.score - left.score);
    const explicitProductIds = new Set(rankedResults.filter(isExplicitMatch).map((result) => (result as { id?: string }).id));
    const requiresHuman = explicitProductIds.size !== 1;
    return { query: rawQuery, normalizedTerms: terms, results: rankedResults, requiresHuman, reason: requiresHuman ? 'no_explicit_unique_match' : null };
  }

  async createProduct(body: Record<string, unknown>) {
    const name = requiredText(body.name, 'name', 200);
    const shopSlug = typeof body.shopSlug === 'string' && body.shopSlug.trim() ? body.shopSlug.trim() : 'demo-shop';
    const slug = optionalText(body.slug, 'slug', 120) || safeSlug(name);
    const sku = optionalText(body.sku, 'sku', 80);
    const variants = Array.isArray(body.variants) ? body.variants : [];
    if (body.variants !== undefined && !Array.isArray(body.variants)) throw new BadRequestException('variants must be an array');
    try {
      return await this.db.transaction(async (client) => {
        const shop = await client.query<{ id: string }>('SELECT id FROM shops WHERE slug = $1', [shopSlug]);
        if (!shop.rowCount) throw new NotFoundException('Shop not found');
        const inserted = await client.query<{ id: string }>(
      `INSERT INTO products (shop_id, sku, slug, name, category, short_description, selling_points, search_aliases, search_keywords,
             materials, dimensions, usage_instructions, care_instructions, currency, list_price, live_price,
             shipping_min_days, shipping_max_days, shipping_fee, shipping_note, is_demo, approval_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,false,'draft') RETURNING id`,
          [shop.rows[0].id, sku, slug, name,
            optionalText(body.category, 'category', 120), optionalText(body.shortDescription, 'shortDescription', 10000),
            stringArray(body.sellingPoints, 'sellingPoints', 100, 2000),
            stringArray(body.searchAliases, 'searchAliases'), stringArray(body.searchKeywords, 'searchKeywords'),
            optionalText(body.materials, 'materials', 4000), optionalText(body.dimensions, 'dimensions', 4000),
            optionalText(body.usageInstructions, 'usageInstructions', 10000), optionalText(body.careInstructions, 'careInstructions', 10000),
            typeof body.currency === 'string' && /^[A-Z]{3}$/.test(body.currency) ? body.currency : 'VND',
            optionalMoney(body.listPrice, 'listPrice'), optionalMoney(body.livePrice, 'livePrice'),
            this.optionalInteger(body.shippingMinDays, 'shippingMinDays'), this.optionalInteger(body.shippingMaxDays, 'shippingMaxDays'),
            optionalMoney(body.shippingFee, 'shippingFee'), optionalText(body.shippingNote, 'shippingNote', 1000)],
        );
        const productId = inserted.rows[0].id;
        for (const raw of variants) await this.insertVariant(client, productId, raw);
        if (body.facts !== undefined && !Array.isArray(body.facts)) throw new BadRequestException('facts must be an array');
        if (body.faqs !== undefined && !Array.isArray(body.faqs)) throw new BadRequestException('faqs must be an array');
        await this.replaceFacts(client, productId, Array.isArray(body.facts) ? body.facts : []);
        await this.replaceFaqs(client, productId, Array.isArray(body.faqs) ? body.faqs : []);
        await this.rebuildSearchTerms(client, productId);
        await client.query('INSERT INTO catalog_audit_log (shop_id, product_id, actor, action) VALUES ($1,$2,$3,$4)', [shop.rows[0].id, productId, optionalText(body.actor, 'actor', 120) || 'local-operator', 'created']);
        return { id: productId, slug, name, approvalStatus: 'draft', isDemo: false };
      });
    } catch (error) { return mapConflict(error); }
  }

  async updateProduct(id: string, body: Record<string, unknown>) {
    const fields: Record<string, { column: string; parse: (value: unknown) => unknown }> = {
      sku: { column: 'sku', parse: (value) => optionalText(value, 'sku', 80) },
      slug: { column: 'slug', parse: (value) => requiredText(value, 'slug', 120) },
      name: { column: 'name', parse: (value) => requiredText(value, 'name', 200) },
      category: { column: 'category', parse: (value) => optionalText(value, 'category', 120) },
      shortDescription: { column: 'short_description', parse: (value) => optionalText(value, 'shortDescription', 10000) },
      materials: { column: 'materials', parse: (value) => optionalText(value, 'materials', 4000) },
      dimensions: { column: 'dimensions', parse: (value) => optionalText(value, 'dimensions', 4000) },
      usageInstructions: { column: 'usage_instructions', parse: (value) => optionalText(value, 'usageInstructions', 10000) },
      careInstructions: { column: 'care_instructions', parse: (value) => optionalText(value, 'careInstructions', 10000) },
      listPrice: { column: 'list_price', parse: (value) => optionalMoney(value, 'listPrice') },
      livePrice: { column: 'live_price', parse: (value) => optionalMoney(value, 'livePrice') },
      shippingFee: { column: 'shipping_fee', parse: (value) => optionalMoney(value, 'shippingFee') },
      shippingNote: { column: 'shipping_note', parse: (value) => optionalText(value, 'shippingNote', 1000) },
      shippingMinDays: { column: 'shipping_min_days', parse: (value) => this.optionalInteger(value, 'shippingMinDays') },
      shippingMaxDays: { column: 'shipping_max_days', parse: (value) => this.optionalInteger(value, 'shippingMaxDays') },
      currency: { column: 'currency', parse: (value) => {
        if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) throw new BadRequestException('currency must be a three-letter uppercase code');
        return value;
      } },
      searchAliases: { column: 'search_aliases', parse: (value) => stringArray(value, 'searchAliases') },
      searchKeywords: { column: 'search_keywords', parse: (value) => stringArray(value, 'searchKeywords') },
    };
    const assignments: string[] = [];
    const values: unknown[] = [];
    for (const [key, field] of Object.entries(fields)) {
      if (Object.hasOwn(body, key)) { values.push(field.parse(body[key])); assignments.push(`${field.column} = $${values.length}`); }
    }
    if (Object.hasOwn(body, 'sellingPoints')) {
      if (!Array.isArray(body.sellingPoints)) throw new BadRequestException('sellingPoints must be an array');
      values.push(stringArray(body.sellingPoints, 'sellingPoints', 100, 2000));
      assignments.push(`selling_points = $${values.length}`);
    }
    if (Object.hasOwn(body, 'variants') && !Array.isArray(body.variants)) throw new BadRequestException('variants must be an array');
    if (Object.hasOwn(body, 'facts') && !Array.isArray(body.facts)) throw new BadRequestException('facts must be an array');
    if (Object.hasOwn(body, 'faqs') && !Array.isArray(body.faqs)) throw new BadRequestException('faqs must be an array');
    if (!assignments.length) throw new BadRequestException('No supported product fields supplied');
    assignments.push("approval_status = 'draft'", 'approved_at = NULL', 'approved_by = NULL', 'verified_at = NULL', 'updated_at = now()');
    values.push(id);
    try {
      return await this.db.transaction(async (client) => {
        const updated = await client.query<{ id: string; shop_id: string }>(`UPDATE products SET ${assignments.join(', ')} WHERE id = $${values.length} RETURNING id, shop_id`, values);
        if (!updated.rowCount) throw new NotFoundException('Product not found');
        if (Array.isArray(body.variants)) await this.replaceVariants(client, id, body.variants);
        if (Array.isArray(body.facts)) await this.replaceFacts(client, id, body.facts);
        if (Array.isArray(body.faqs)) await this.replaceFaqs(client, id, body.faqs);
        await this.rebuildSearchTerms(client, id);
        await client.query("INSERT INTO catalog_audit_log (shop_id, product_id, actor, action) VALUES ($1,$2,$3,'updated')", [updated.rows[0].shop_id, id, optionalText(body.actor, 'actor', 120) || 'local-operator']);
        return { id, approvalStatus: 'draft' };
      });
    } catch (error) { return mapConflict(error); }
  }

  async approveProduct(id: string, actorInput?: string) {
    const actor = requiredText(actorInput, 'approvedBy', 120);
    return this.db.transaction(async (client) => {
      const result = await client.query<{ id: string; shop_id: string; is_demo: boolean; list_price: string | null }>(
        'SELECT id, shop_id, is_demo, list_price FROM products WHERE id = $1 FOR UPDATE', [id]);
      if (!result.rowCount) throw new NotFoundException('Product not found');
      const product = result.rows[0];
      if (product.is_demo) throw new BadRequestException('Demo product must be replaced with real shop data before approval');
      if (product.list_price === null) throw new BadRequestException('Set a verified list price before approval');
      const variantCount = await client.query<{ count: string }>(
        `SELECT count(*) FROM product_variants v LEFT JOIN inventory i ON i.variant_id = v.id
         WHERE v.product_id = $1 AND v.active AND i.variant_id IS NOT NULL`, [id]);
      if (Number(variantCount.rows[0].count) === 0) throw new BadRequestException('Add at least one active variant with an inventory record before approval');
      const imageCount = await client.query<{ count: string }>("SELECT count(*) FROM product_media WHERE product_id=$1 AND media_type='image' AND approval_status='approved'", [id]);
      if (Number(imageCount.rows[0].count) === 0) throw new BadRequestException('Upload and approve at least one product image before approval');
      await client.query("UPDATE products SET approval_status='approved', approved_at=now(), approved_by=$2, verified_at=now(), updated_at=now() WHERE id=$1", [id, actor]);
      await client.query("UPDATE product_facts SET approval_status='approved',approved_at=now(),approved_by=$2,verified_at=now(),updated_at=now() WHERE product_id=$1 AND approval_status='draft'", [id, actor]);
      await client.query("UPDATE product_faq SET approval_status='approved',approved_at=now(),approved_by=$2,verified_at=now(),updated_at=now() WHERE product_id=$1 AND approval_status='draft'", [id, actor]);
      await client.query("INSERT INTO catalog_audit_log (shop_id, product_id, actor, action) VALUES ($1,$2,$3,'approved')", [product.shop_id, id, actor]);
      return { id, approvalStatus: 'approved', approvedBy: actor };
    });
  }

  async archiveProduct(id: string, actorInput?: string) {
    const actor = optionalText(actorInput, 'actor', 120) || 'local-operator';
    return this.db.transaction(async (client) => {
      const result = await client.query<{ shop_id: string }>('UPDATE products SET approval_status=\'archived\', updated_at=now() WHERE id=$1 RETURNING shop_id', [id]);
      if (!result.rowCount) throw new NotFoundException('Product not found');
      await client.query("INSERT INTO catalog_audit_log (shop_id, product_id, actor, action) VALUES ($1,$2,$3,'archived')", [result.rows[0].shop_id, id, actor]);
      return { id, approvalStatus: 'archived' };
    });
  }

  async addVariant(productId: string, body: Record<string, unknown>) {
    const product = await this.db.query('SELECT id FROM products WHERE id=$1', [productId]);
    if (!product.rowCount) throw new NotFoundException('Product not found');
    return this.db.transaction(async (client) => {
      const variantId = await this.insertVariant(client, productId, body);
      await client.query("UPDATE products SET approval_status='draft', approved_at=NULL, approved_by=NULL, verified_at=NULL, updated_at=now() WHERE id=$1", [productId]);
      await this.rebuildSearchTerms(client, productId);
      return { id: variantId, productId, approvalStatus: 'draft' };
    });
  }

  async updateVariant(variantId: string, body: Record<string, unknown>) {
    const columns: Record<string, { column: string; parse: (value: unknown) => unknown }> = {
      sku: { column: 'sku', parse: (value) => optionalText(value, 'sku', 80) },
      name: { column: 'name', parse: (value) => requiredText(value, 'name', 200) },
      priceOverride: { column: 'price_override', parse: (value) => optionalMoney(value, 'priceOverride') },
      active: { column: 'active', parse: (value) => {
        if (typeof value !== 'boolean') throw new BadRequestException('active must be true or false');
        return value;
      } },
      attributes: { column: 'attributes', parse: (value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('attributes must be an object');
        return JSON.stringify(value);
      } },
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, spec] of Object.entries(columns)) {
      if (Object.hasOwn(body, key)) {
        values.push(spec.parse(body[key]));
        sets.push(`${spec.column}=$${values.length}${key === 'attributes' ? '::jsonb' : ''}`);
      }
    }
    if (!sets.length) throw new BadRequestException('No supported variant fields supplied');
    values.push(variantId);
    try {
      return await this.db.transaction(async (client) => {
        const result = await client.query<{ id: string; product_id: string; shop_id: string }>(
          `UPDATE product_variants v SET ${sets.join(', ')} FROM products p WHERE v.id=$${values.length} AND p.id=v.product_id RETURNING v.id, v.product_id, p.shop_id`, values);
        if (!result.rowCount) throw new NotFoundException('Variant not found');
        const row = result.rows[0];
        await client.query("UPDATE products SET approval_status='draft', approved_at=NULL, approved_by=NULL, verified_at=NULL, updated_at=now() WHERE id=$1", [row.product_id]);
        await this.rebuildSearchTerms(client, row.product_id);
        await client.query("INSERT INTO catalog_audit_log (shop_id, product_id, actor, action, details) VALUES ($1,$2,$3,'updated',$4)", [row.shop_id, row.product_id, optionalText(body.actor, 'actor', 120) || 'local-operator', JSON.stringify({ variantId })]);
        return { id: row.id, productId: row.product_id, approvalStatus: 'draft' };
      });
    } catch (error) { return mapConflict(error); }
  }

  private async insertVariant(client: PoolClient, productId: string, raw: unknown) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Each variant must be an object');
    const body = raw as Record<string, unknown>;
    const name = requiredText(body.name || 'Mặc định', 'variant.name', 200);
    const attributes = body.attributes && typeof body.attributes === 'object' && !Array.isArray(body.attributes) ? body.attributes : {};
    const sku = optionalText(body.sku, 'variant.sku', 80);
    const price = optionalMoney(body.priceOverride, 'priceOverride');
    const onHand = body.quantityOnHand === undefined ? 0 : Number(body.quantityOnHand);
    const reserved = body.quantityReserved === undefined ? 0 : Number(body.quantityReserved);
    if (!Number.isInteger(onHand) || onHand < 0 || !Number.isInteger(reserved) || reserved < 0 || reserved > onHand) throw new BadRequestException('Variant inventory must be non-negative integers; reserved cannot exceed on-hand');
    const inserted = await client.query<{ id: string }>(
      'INSERT INTO product_variants (product_id, sku, name, attributes, price_override) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [productId, sku, name, JSON.stringify(attributes), price]);
    await client.query('INSERT INTO inventory (variant_id, quantity_on_hand, quantity_reserved) VALUES ($1,$2,$3)', [inserted.rows[0].id, onHand, reserved]);
    return inserted.rows[0].id;
  }

  private async replaceVariants(client: PoolClient, productId: string, rawVariants: unknown[]) {
    const current = await client.query<{ id: string }>('SELECT id FROM product_variants WHERE product_id=$1 AND active=true', [productId]);
    const keptIds = new Set<string>();
    for (const raw of rawVariants) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Each variant must be an object');
      const body = raw as Record<string, unknown>;
      const id = typeof body.id === 'string' ? body.id : null;
      if (!id) { await this.insertVariant(client, productId, body); continue; }
      if (keptIds.has(id)) throw new BadRequestException('Duplicate variant id');
      const name = requiredText(body.name, 'variant.name', 200);
      const sku = optionalText(body.sku, 'variant.sku', 80);
      const price = optionalMoney(body.priceOverride, 'priceOverride');
      const attrs = body.attributes && typeof body.attributes === 'object' && !Array.isArray(body.attributes) ? body.attributes : {};
      const onHand = Number(body.quantityOnHand);
      const reserved = body.quantityReserved === undefined ? 0 : Number(body.quantityReserved);
      if (!Number.isInteger(onHand) || onHand < 0 || !Number.isInteger(reserved) || reserved < 0 || reserved > onHand) throw new BadRequestException('Variant inventory must be non-negative integers; reserved cannot exceed on-hand');
      const updated = await client.query('UPDATE product_variants SET sku=$3, name=$4, attributes=$5::jsonb, price_override=$6, active=true WHERE id=$1 AND product_id=$2', [id, productId, sku, name, JSON.stringify(attrs), price]);
      if (!updated.rowCount) throw new BadRequestException('Variant does not belong to this product');
      await client.query('INSERT INTO inventory (variant_id, quantity_on_hand, quantity_reserved) VALUES ($1,$2,$3) ON CONFLICT (variant_id) DO UPDATE SET quantity_on_hand=EXCLUDED.quantity_on_hand, quantity_reserved=EXCLUDED.quantity_reserved, updated_at=now()', [id, onHand, reserved]);
      keptIds.add(id);
    }
    const removed = current.rows.map((row) => row.id).filter((id) => !keptIds.has(id));
    if (removed.length) await client.query('UPDATE product_variants SET active=false WHERE id=ANY($1::uuid[])', [removed]);
  }

  private async replaceFacts(client: PoolClient, productId: string, rawFacts: unknown[]) {
    const current = await client.query<{ id: string }>("SELECT id FROM product_facts WHERE product_id=$1 AND approval_status <> 'archived'", [productId]);
    const kept = new Set<string>();
    for (let position = 0; position < rawFacts.length; position++) {
      const raw = rawFacts[position];
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Each fact must be an object');
      const fact = raw as Record<string, unknown>;
      const label = requiredText(fact.label, 'fact.label', 250);
      const value = requiredText(fact.value, 'fact.value', 10000);
      const factKey = optionalText(fact.factKey, 'factKey', 120) || safeSlug(label);
      const unit = optionalText(fact.unit, 'fact.unit', 40);
      const source = optionalText(fact.source, 'fact.source', 300);
      const keywords = stringArray(fact.searchTerms, 'fact.searchTerms', 100, 250);
      const variantId = optionalText(fact.variantId, 'fact.variantId', 80);
      const id = typeof fact.id === 'string' ? fact.id : null;
      if (id) {
        if (kept.has(id)) throw new BadRequestException('Duplicate fact id');
        const updated = await client.query(
          `UPDATE product_facts SET variant_id=$3,fact_key=$4,label=$5,value_text=$6,unit=$7,search_terms=$8,source=$9,
             approval_status='draft',verified_at=NULL,approved_at=NULL,approved_by=NULL,position=$10,updated_at=now()
           WHERE id=$1 AND product_id=$2`, [id, productId, variantId, factKey, label, value, unit, keywords, source, position]);
        if (!updated.rowCount) throw new BadRequestException('Fact does not belong to this product');
        kept.add(id);
      } else {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO product_facts (product_id,variant_id,fact_key,label,value_text,unit,search_terms,source,position)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [productId, variantId, factKey, label, value, unit, keywords, source, position]);
        kept.add(inserted.rows[0].id);
      }
    }
    const removed = current.rows.map((row) => row.id).filter((id) => !kept.has(id));
    if (removed.length) await client.query("UPDATE product_facts SET approval_status='archived',approved_at=NULL,approved_by=NULL,verified_at=NULL,updated_at=now() WHERE id=ANY($1::uuid[])", [removed]);
  }

  private async replaceFaqs(client: PoolClient, productId: string, rawFaqs: unknown[]) {
    const current = await client.query<{ id: string }>("SELECT id FROM product_faq WHERE product_id=$1 AND approval_status <> 'archived'", [productId]);
    const kept = new Set<string>();
    for (const raw of rawFaqs) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('Each FAQ must be an object');
      const faq = raw as Record<string, unknown>;
      const question = requiredText(faq.question, 'faq.question', 5000);
      const answer = requiredText(faq.answer ?? faq.approvedAnswer, 'faq.answer', 10000);
      const searchTerms = stringArray(faq.searchTerms, 'faq.searchTerms', 100, 250);
      const source = optionalText(faq.source, 'faq.source', 300);
      const id = typeof faq.id === 'string' ? faq.id : null;
      if (id) {
        if (kept.has(id)) throw new BadRequestException('Duplicate FAQ id');
        const updated = await client.query(
          `UPDATE product_faq SET question=$3,approved_answer=$4,search_terms=$5,source=$6,
             approval_status='draft',approved_at=NULL,approved_by=NULL,verified_at=NULL,updated_at=now()
           WHERE id=$1 AND product_id=$2`, [id, productId, question, answer, searchTerms, source]);
        if (!updated.rowCount) throw new BadRequestException('FAQ does not belong to this product');
        kept.add(id);
      } else {
        const inserted = await client.query<{ id: string }>(
          'INSERT INTO product_faq (product_id,question,approved_answer,search_terms,source) VALUES ($1,$2,$3,$4,$5) RETURNING id',
          [productId, question, answer, searchTerms, source]);
        kept.add(inserted.rows[0].id);
      }
    }
    const removed = current.rows.map((row) => row.id).filter((id) => !kept.has(id));
    if (removed.length) await client.query("UPDATE product_faq SET approval_status='archived',approved_at=NULL,approved_by=NULL,verified_at=NULL,updated_at=now() WHERE id=ANY($1::uuid[])", [removed]);
  }

  private async rebuildSearchTerms(client: PoolClient, productId: string) {
    await client.query('DELETE FROM product_search_terms WHERE product_id=$1', [productId]);
    const product = await client.query<{ name: string; sku: string | null; category: string | null; search_aliases: string[]; search_keywords: string[] }>(
      'SELECT name,sku,category,search_aliases,search_keywords FROM products WHERE id=$1', [productId]);
    if (!product.rowCount) return;
    const entries: Array<{ type: string; term: string; factId?: string; faqId?: string }> = [];
    const row = product.rows[0];
    for (const [type, term] of [['name', row.name], ['sku', row.sku || ''], ['category', row.category || '']] as const) if (term) entries.push({ type, term });
    for (const term of row.search_aliases || []) entries.push({ type: 'alias', term });
    for (const term of row.search_keywords || []) entries.push({ type: 'keyword', term });
    const variants = await client.query<{ id: string; name: string; sku: string | null; attributes: Record<string, unknown> }>(
      'SELECT id,name,sku,attributes FROM product_variants WHERE product_id=$1 AND active', [productId]);
    for (const variant of variants.rows) {
      entries.push({ type: 'variant', term: variant.name });
      if (variant.sku) entries.push({ type: 'variant', term: variant.sku });
      for (const [key, value] of Object.entries(variant.attributes || {})) entries.push({ type: 'variant', term: `${key} ${String(value)}` });
    }
    const facts = await client.query<{ id: string; label: string; value_text: string; unit: string | null; search_terms: string[] }>(
      "SELECT id,label,value_text,unit,search_terms FROM product_facts WHERE product_id=$1 AND approval_status <> 'archived'", [productId]);
    for (const fact of facts.rows) {
      entries.push({ type: 'fact', term: fact.label, factId: fact.id }, { type: 'fact', term: fact.value_text, factId: fact.id }, { type: 'fact', term: `${fact.label} ${fact.value_text} ${fact.unit || ''}`, factId: fact.id });
      for (const term of fact.search_terms || []) entries.push({ type: 'fact', term, factId: fact.id });
    }
    const faqs = await client.query<{ id: string; question: string; search_terms: string[] }>(
      "SELECT id,question,search_terms FROM product_faq WHERE product_id=$1 AND approval_status <> 'archived'", [productId]);
    for (const faq of faqs.rows) {
      entries.push({ type: 'faq', term: faq.question, faqId: faq.id });
      for (const term of faq.search_terms || []) entries.push({ type: 'faq', term, faqId: faq.id });
    }
    const unique = new Map<string, { entry: (typeof entries)[number]; normalized: string }>();
    for (const entry of entries) {
      const normalized = normalizeSearchText(entry.term);
      if (!normalized) continue;
      for (const indexedTerm of new Set([normalized, ...searchNgrams(entry.term)])) {
        unique.set(`${entry.type}|${entry.factId || ''}|${entry.faqId || ''}|${indexedTerm}`, { entry, normalized: indexedTerm });
      }
    }
    const indexedRows = [...unique.values()];
    if (indexedRows.length) await client.query(
      `INSERT INTO product_search_terms (product_id,fact_id,faq_id,term_type,term,normalized_term)
       SELECT $1, row.fact_id, row.faq_id, row.term_type, row.term, row.normalized_term
       FROM unnest($2::uuid[],$3::uuid[],$4::text[],$5::text[],$6::text[])
         AS row(fact_id,faq_id,term_type,term,normalized_term)
       ON CONFLICT DO NOTHING`,
      [productId,
        indexedRows.map(({ entry }) => entry.factId || null),
        indexedRows.map(({ entry }) => entry.faqId || null),
        indexedRows.map(({ entry }) => entry.type),
        indexedRows.map(({ entry }) => entry.term),
        indexedRows.map(({ normalized }) => normalized)],
    );
  }

  private optionalInteger(value: unknown, label: string): number | null {
    if (value === undefined || value === null || value === '') return null;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0) throw new BadRequestException(`${label} must be a non-negative integer`);
    return number;
  }

  async updateStock(variantId: string, body: Record<string, unknown>) {
    const onHand = Number(body.quantityOnHand);
    const reserved = body.quantityReserved === undefined ? 0 : Number(body.quantityReserved);
    if (!Number.isInteger(onHand) || onHand < 0 || !Number.isInteger(reserved) || reserved < 0 || reserved > onHand) throw new BadRequestException('quantityOnHand and quantityReserved must be non-negative integers; reserved cannot exceed on-hand');
    return this.db.transaction(async (client) => {
      const result = await client.query<{ product_id: string; shop_id: string }>(
        `UPDATE inventory i SET quantity_on_hand=$2, quantity_reserved=$3, updated_at=now()
         FROM product_variants v, products p WHERE i.variant_id=$1 AND v.id=i.variant_id AND p.id=v.product_id
         RETURNING p.id AS product_id, p.shop_id`, [variantId, onHand, reserved]);
      if (!result.rowCount) throw new NotFoundException('Variant inventory not found');
      const row = result.rows[0];
      await client.query("UPDATE products SET approval_status='draft', approved_at=NULL, approved_by=NULL, verified_at=NULL, updated_at=now() WHERE id=$1", [row.product_id]);
      await client.query("INSERT INTO catalog_audit_log (shop_id, product_id, actor, action, details) VALUES ($1,$2,$3,'updated',$4)", [row.shop_id, row.product_id, optionalText(body.actor, 'actor', 120) || 'local-operator', JSON.stringify({ variantId, quantityOnHand: onHand, quantityReserved: reserved })]);
      return { variantId, quantityOnHand: onHand, quantityReserved: reserved, availableQuantity: onHand - reserved, approvalStatus: 'draft' };
    });
  }

  async addFaq(productId: string, body: Record<string, unknown>) {
    const question = requiredText(body.question, 'question', 5000);
    const answer = requiredText(body.approvedAnswer, 'approvedAnswer', 10000);
    const searchTerms = stringArray(body.searchTerms, 'searchTerms', 100, 250);
    const source = optionalText(body.source, 'source', 300);
    return this.db.transaction(async (client) => {
      const product = await client.query('SELECT id FROM products WHERE id=$1', [productId]);
      if (!product.rowCount) throw new NotFoundException('Product not found');
      const result = await client.query<{ id: string }>(
        'INSERT INTO product_faq (product_id,question,approved_answer,search_terms,source) VALUES ($1,$2,$3,$4,$5) RETURNING id', [productId, question, answer, searchTerms, source]);
      await this.rebuildSearchTerms(client, productId);
      return { id: result.rows[0].id, productId, approvalStatus: 'draft' };
    });
  }

  async approveFaq(id: string, actorInput?: string) {
    const actor = requiredText(actorInput, 'approvedBy', 120);
    const result = await this.db.query<{ id: string }>(
      "UPDATE product_faq SET approval_status='approved', approved_at=now(), approved_by=$2, updated_at=now() WHERE id=$1 AND EXISTS (SELECT 1 FROM products p WHERE p.id=product_faq.product_id AND p.approval_status='approved' AND p.is_demo=false) RETURNING id", [id, actor]);
    if (!result.rowCount) throw new BadRequestException('FAQ not found or its product is not approved');
    return { id, approvalStatus: 'approved', approvedBy: actor };
  }
}
