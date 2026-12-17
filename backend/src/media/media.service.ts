import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { DatabaseService } from '../database/database.service';

const imageMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']);
const required = (value: unknown, field: string) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) throw new BadRequestException(`${field} is required`);
  return value.trim();
};

@Injectable()
export class MediaService {
  constructor(private readonly db: DatabaseService) {}

  async add(productId: string, file: { filename: string; originalname: string; mimetype: string; size: number }, body: Record<string, string>) {
    const mediaType = imageMimes.has(file.mimetype) ? 'image' : 'video';
    const isPrimary = body.isPrimary === 'true';
    if (mediaType === 'video' && isPrimary) {
      await unlink(resolve(__dirname, '../../uploads/products', file.filename)).catch(() => undefined);
      throw new BadRequestException('A video cannot be the primary product image');
    }
    try {
      return await this.db.transaction(async (client) => {
        const product = await client.query<{ shop_id: string }>('SELECT shop_id FROM products WHERE id=$1 AND approval_status <> \'archived\'', [productId]);
        if (!product.rowCount) throw new NotFoundException('Product not found');
        if (isPrimary) await client.query("UPDATE product_media SET is_primary=false WHERE product_id=$1 AND media_type='image' AND approval_status <> 'archived'", [productId]);
        const publicPath = `/media/${file.filename}`;
        const result = await client.query<{ id: string }>(
          `INSERT INTO product_media (product_id, media_type, storage_key, public_path, original_filename, mime_type, size_bytes, alt_text, caption, position, is_primary)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [productId, mediaType, file.filename, publicPath, file.originalname.slice(0, 500), file.mimetype, file.size,
            body.altText?.slice(0, 500) || null, body.caption?.slice(0, 500) || null,
            Math.max(0, Number.isInteger(Number(body.position)) ? Number(body.position) : 0), isPrimary]);
        await client.query("UPDATE products SET approval_status='draft', approved_at=NULL, approved_by=NULL, verified_at=NULL, updated_at=now() WHERE id=$1", [productId]);
        await client.query("INSERT INTO catalog_audit_log (shop_id, product_id, actor, action, details) VALUES ($1,$2,$3,'updated',$4)", [product.rows[0].shop_id, productId, body.actor?.slice(0, 120) || 'local-operator', JSON.stringify({ mediaId: result.rows[0].id, mediaType })]);
        return { id: result.rows[0].id, productId, mediaType, path: publicPath, approvalStatus: 'draft', isPrimary };
      });
    } catch (error) {
      await unlink(resolve(__dirname, '../../uploads/products', file.filename)).catch(() => undefined);
      throw error;
    }
  }

  async approve(id: string, actorInput?: string) {
    const actor = required(actorInput, 'approvedBy');
    const result = await this.db.query<{ id: string; product_id: string; shop_id: string }>(
      `UPDATE product_media m SET approval_status='approved', approved_at=now(), approved_by=$2
       FROM products p WHERE m.id=$1 AND m.approval_status <> 'archived' AND p.id=m.product_id AND p.approval_status <> 'archived'
       RETURNING m.id, m.product_id, p.shop_id`, [id, actor]);
    if (!result.rowCount) throw new NotFoundException('Media or active product not found');
    const row = result.rows[0];
    await this.db.query("INSERT INTO catalog_audit_log (shop_id, product_id, actor, action, details) VALUES ($1,$2,$3,'approved',$4)", [row.shop_id, row.product_id, actor, JSON.stringify({ mediaId: id })]);
    return { id, approvalStatus: 'approved', approvedBy: actor };
  }

  async updateNotes(id: string, body: Record<string, unknown>) {
    const actor = typeof body.actor === 'string' && body.actor.trim() ? body.actor.trim().slice(0, 120) : 'local-operator';
    const parseNote = (value: unknown, field: string) => {
      if (value === undefined || value === null || value === '') return null;
      if (typeof value !== 'string' || value.length > 500) throw new BadRequestException(`${field} must be text of at most 500 characters`);
      return value.trim() || null;
    };
    const altText = parseNote(body.altText, 'altText');
    const caption = parseNote(body.caption, 'caption');
    return this.db.transaction(async (client) => {
      const result = await client.query<{ product_id: string; shop_id: string }>(
        `UPDATE product_media m SET alt_text=$2,caption=$3,approval_status='draft',approved_at=NULL,approved_by=NULL
         FROM products p WHERE m.id=$1 AND m.approval_status <> 'archived' AND p.id=m.product_id AND p.approval_status <> 'archived'
         RETURNING m.product_id,p.shop_id`, [id, altText, caption]);
      if (!result.rowCount) throw new NotFoundException('Media or active product not found');
      const row = result.rows[0];
      await client.query("UPDATE products SET approval_status='draft',approved_at=NULL,approved_by=NULL,verified_at=NULL,updated_at=now() WHERE id=$1", [row.product_id]);
      await client.query("INSERT INTO catalog_audit_log (shop_id,product_id,actor,action,details) VALUES ($1,$2,$3,'updated',$4)", [row.shop_id, row.product_id, actor, JSON.stringify({ mediaId: id, notesUpdated: true })]);
      return { id, approvalStatus: 'draft', altText, caption };
    });
  }

  async archive(id: string) {
    return this.db.transaction(async (client) => {
      const result = await client.query<{ product_id: string; shop_id: string }>(
        `UPDATE product_media m SET approval_status='archived', is_primary=false
         FROM products p WHERE m.id=$1 AND p.id=m.product_id RETURNING m.product_id, p.shop_id`, [id]);
      if (!result.rowCount) throw new NotFoundException('Media not found');
      const row = result.rows[0];
      await client.query("UPDATE products SET approval_status='draft', approved_at=NULL, approved_by=NULL, verified_at=NULL, updated_at=now() WHERE id=$1", [row.product_id]);
      await client.query("INSERT INTO catalog_audit_log (shop_id, product_id, actor, action, details) VALUES ($1,$2,$3,'updated',$4)", [row.shop_id, row.product_id, 'local-operator', JSON.stringify({ mediaId: id, archived: true })]);
      return { id, approvalStatus: 'archived' };
    });
  }
}
