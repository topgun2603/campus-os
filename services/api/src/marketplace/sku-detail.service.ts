import {
  ConflictException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { cleanImage, sniffUpload } from '../storage/clean-upload';
import { FileStore, objectKey, tenantOf } from '../storage/storage.service';
import type { ObjectStream } from '../storage/storage.service';
import {
  MAX_SKU_IMAGE_BYTES,
  MAX_SKU_IMAGES,
  MAX_SKU_TIERS,
  MAX_SKU_VARIANTS,
} from './marketplace.dto';
import type {
  SkuImageOrder,
  SkuImagePatch,
  SkuPriceTiers,
  SkuStockChange,
  SkuVariantInput,
  SkuVariantPatch,
  VendorSku,
} from './marketplace.dto';
import { VendorPortalService } from './vendor-portal.service';

/** An uploaded file, as multer's memory storage hands it over. */
export interface UploadedImage {
  buffer: Buffer;
  mimetype: string;
  size: number;
}

/**
 * A SKU's product detail, written by its own vendor (S4-MKT-05): photographs,
 * variants with their stock, bulk tiers, and stock movements.
 *
 * Every write locks the SKU row first, with the vendor id in the WHERE, so
 * another vendor's SKU is simply not found and two writes to one SKU's
 * photographs or tiers cannot interleave. Every write is audited in the
 * platform tenant's trail, in the transaction that made it.
 *
 * The rules the database also holds (0243) are checked here first, so a
 * vendor is told in words: stock never below zero, a tier never above the
 * base price.
 */
@Injectable()
export class SkuDetailService {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FileStore,
    private readonly portal: VendorPortalService,
  ) {}

  // ------------------------------------------------------------- photographs

  /**
   * Stores a photograph of a SKU, as a creator's is stored: the bytes decide
   * the type, the picture is re-encoded so no EXIF survives, the object goes
   * in first and the row second, and a row that is refused leaves no orphan.
   * The first photograph is the cover.
   */
  async addImage(skuId: string, file: UploadedImage | undefined, altText: string): Promise<VendorSku> {
    const me = await this.portal.reach();
    const tenantId = this.tenantId();
    if (!file) throw new UnprocessableEntityException('No photograph was sent.');
    if (file.size > MAX_SKU_IMAGE_BYTES) {
      throw new PayloadTooLargeException(`A photograph may be at most ${MAX_SKU_IMAGE_BYTES / 1024 / 1024} MB.`);
    }
    const sniffed = sniffUpload(file.buffer);
    if (!sniffed || sniffed.kind !== 'photo') {
      throw new UnsupportedMediaTypeException('A product photograph must be a JPEG, PNG or WebP.');
    }
    let clean: Awaited<ReturnType<typeof cleanImage>>;
    try {
      clean = await cleanImage(file.buffer, sniffed.contentType);
    } catch {
      throw new UnsupportedMediaTypeException('That file is not a picture that can be read.');
    }
    if (clean.bytes.byteLength > MAX_SKU_IMAGE_BYTES) {
      throw new PayloadTooLargeException('That photograph is too large even once compressed.');
    }

    // Before the bytes are stored: another vendor's SKU stores nothing.
    await this.db.withCurrentTenant((client) => this.lockSku(client, me.vendorId, skuId, false));

    const key = objectKey(tenantId, 'sku-image', skuId);
    await this.files.put(key, clean.bytes, sniffed.contentType);
    await this.db
      .mutate(async (client, audit) => {
        const sku = await this.lockSku(client, me.vendorId, skuId);
        const { rows: count } = await client.query<{ n: number; next: number }>(
          'SELECT count(*)::int AS n, coalesce(max(position) + 1, 0)::int AS next FROM vendor_sku_image WHERE sku_id = $1',
          [skuId],
        );
        const n = count[0]?.n ?? 0;
        if (n >= MAX_SKU_IMAGES) {
          throw new ConflictException(`A product has at most ${MAX_SKU_IMAGES} photographs. Remove one first.`);
        }
        const { rows } = await client
          .query<{ id: string }>(
            `INSERT INTO vendor_sku_image
               (tenant_id, branch_id, vendor_id, sku_id, position, is_cover, alt_text, object_key, content_type,
                bytes, width, height)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             RETURNING id`,
            [
              sku.branch_id,
              me.vendorId,
              skuId,
              count[0]?.next ?? 0,
              n === 0,
              altText.trim(),
              key,
              sniffed.contentType,
              clean.bytes.byteLength,
              clean.width,
              clean.height,
            ],
          )
          .catch(detailRefusal);
        audit({
          action: 'vendor_sku.image_added',
          entityType: 'vendor_sku',
          entityId: skuId,
          branchId: sku.branch_id,
          summary: `${me.vendorName} added a photograph to ${sku.sku_code}`,
          after: {
            imageId: rows[0]?.id,
            altText: altText.trim(),
            contentType: sniffed.contentType,
            bytes: clean.bytes.byteLength,
            cover: n === 0,
          },
        });
      })
      .catch(async (error: unknown) => {
        await this.files.remove(key).catch(() => undefined);
        throw error;
      });
    return this.portal.sku(me.vendorId, skuId);
  }

  /** New alt text, or this photograph made the cover. */
  async updateImage(skuId: string, imageId: string, body: SkuImagePatch): Promise<VendorSku> {
    const me = await this.portal.reach();
    if (body.altText === undefined && body.cover === undefined) {
      throw new UnprocessableEntityException('Nothing to change.');
    }
    await this.db.mutate(async (client, audit) => {
      const sku = await this.lockSku(client, me.vendorId, skuId);
      const image = await this.image(client, skuId, imageId);
      const after: Record<string, unknown> = {};
      if (body.altText !== undefined) {
        await client
          .query('UPDATE vendor_sku_image SET alt_text = $2 WHERE id = $1', [imageId, body.altText.trim()])
          .catch(detailRefusal);
        after['altText'] = body.altText.trim();
      }
      if (body.cover && !image.is_cover) {
        await client.query('UPDATE vendor_sku_image SET is_cover = false WHERE sku_id = $1 AND is_cover', [skuId]);
        await client.query('UPDATE vendor_sku_image SET is_cover = true WHERE id = $1', [imageId]);
        after['cover'] = true;
      }
      audit({
        action: body.cover && !image.is_cover ? 'vendor_sku.image_cover' : 'vendor_sku.image_updated',
        entityType: 'vendor_sku',
        entityId: skuId,
        branchId: sku.branch_id,
        summary: `${me.vendorName} changed a photograph of ${sku.sku_code}`,
        before: { imageId, altText: image.alt_text, cover: image.is_cover },
        after: { imageId, ...after },
      });
    });
    return this.portal.sku(me.vendorId, skuId);
  }

  /** Every photograph of the SKU, each once, in the new order. */
  async reorderImages(skuId: string, body: SkuImageOrder): Promise<VendorSku> {
    const me = await this.portal.reach();
    await this.db.mutate(async (client, audit) => {
      const sku = await this.lockSku(client, me.vendorId, skuId);
      const { rows } = await client.query<{ id: string }>(
        'SELECT id FROM vendor_sku_image WHERE sku_id = $1 ORDER BY position, id',
        [skuId],
      );
      const before = rows.map((r) => r.id);
      const same =
        before.length === body.imageIds.length && body.imageIds.every((id) => before.includes(id));
      if (!same) {
        throw new UnprocessableEntityException('Name every photograph of this product once, and nothing else.');
      }
      for (const [position, id] of body.imageIds.entries()) {
        await client.query('UPDATE vendor_sku_image SET position = $2 WHERE id = $1', [id, position]);
      }
      audit({
        action: 'vendor_sku.images_reordered',
        entityType: 'vendor_sku',
        entityId: skuId,
        branchId: sku.branch_id,
        summary: `${me.vendorName} reordered the photographs of ${sku.sku_code}`,
        before: { imageIds: before },
        after: { imageIds: body.imageIds },
      });
    });
    return this.portal.sku(me.vendorId, skuId);
  }

  /** Removes a photograph; the rest close up, and the first becomes the cover if the cover went. */
  async removeImage(skuId: string, imageId: string): Promise<VendorSku> {
    const me = await this.portal.reach();
    const key = await this.db.mutate(async (client, audit) => {
      const sku = await this.lockSku(client, me.vendorId, skuId);
      const image = await this.image(client, skuId, imageId);
      await client.query('DELETE FROM vendor_sku_image WHERE id = $1', [imageId]);
      const { rows: rest } = await client.query<{ id: string }>(
        'SELECT id FROM vendor_sku_image WHERE sku_id = $1 ORDER BY position, id',
        [skuId],
      );
      for (const [position, row] of rest.entries()) {
        await client.query('UPDATE vendor_sku_image SET position = $2 WHERE id = $1', [row.id, position]);
      }
      if (image.is_cover && rest[0]) {
        await client.query('UPDATE vendor_sku_image SET is_cover = true WHERE id = $1', [rest[0].id]);
      }
      audit({
        action: 'vendor_sku.image_removed',
        entityType: 'vendor_sku',
        entityId: skuId,
        branchId: sku.branch_id,
        summary: `${me.vendorName} removed a photograph of ${sku.sku_code}`,
        before: { imageId, altText: image.alt_text, cover: image.is_cover },
      });
      return image.object_key;
    });
    // Once the row no longer names it.
    await this.files.remove(key).catch(() => undefined);
    return this.portal.sku(me.vendorId, skuId);
  }

  /** One of the caller's vendor's photographs, as bytes. */
  async imageBytes(skuId: string, imageId: string): Promise<ObjectStream> {
    const me = await this.portal.reach();
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ tenant_id: string; object_key: string }>(
        `SELECT i.tenant_id, i.object_key FROM vendor_sku_image i
          WHERE i.id = $1 AND i.sku_id = $2 AND i.vendor_id = $3`,
        [imageId, skuId, me.vendorId],
      );
      return rows[0];
    });
    if (!row || tenantOf(row.object_key) !== row.tenant_id) throw new NotFoundException('No such photograph.');
    const object = await this.files.open(row.object_key);
    if (!object) throw new NotFoundException('No such photograph.');
    return object;
  }

  // ---------------------------------------------------------------- variants

  async addVariant(skuId: string, body: SkuVariantInput): Promise<VendorSku> {
    const me = await this.portal.reach();
    const size = blank(body.size);
    const colour = blank(body.colour);
    if (!size && !colour) throw new UnprocessableEntityException('A variant has a size, a colour, or both.');
    await this.db.mutate(async (client, audit) => {
      const sku = await this.lockSku(client, me.vendorId, skuId);
      const { rows: count } = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM vendor_sku_variant WHERE sku_id = $1',
        [skuId],
      );
      if ((count[0]?.n ?? 0) >= MAX_SKU_VARIANTS) {
        throw new ConflictException(`A product has at most ${MAX_SKU_VARIANTS} variants.`);
      }
      const { rows } = await client
        .query<{ id: string }>(
          `INSERT INTO vendor_sku_variant
             (tenant_id, branch_id, vendor_id, sku_id, size, colour, stock, unit_price_paise, position)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [sku.branch_id, me.vendorId, skuId, size, colour, body.stock, body.unitPricePaise ?? null, body.position ?? 0],
        )
        .catch(detailRefusal);
      audit({
        action: 'vendor_sku.variant_added',
        entityType: 'vendor_sku',
        entityId: skuId,
        branchId: sku.branch_id,
        summary: `${me.vendorName} added ${[size, colour].filter(Boolean).join(', ')} to ${sku.sku_code}`,
        after: { variantId: rows[0]?.id, size, colour, stock: body.stock, unitPricePaise: body.unitPricePaise ?? null },
      });
    });
    return this.portal.sku(me.vendorId, skuId);
  }

  async updateVariant(skuId: string, variantId: string, body: SkuVariantPatch): Promise<VendorSku> {
    const me = await this.portal.reach();
    const values: Array<[string, string, unknown]> = [];
    if (body.size !== undefined) values.push(['size', 'size', blank(body.size)]);
    if (body.colour !== undefined) values.push(['colour', 'colour', blank(body.colour)]);
    if (body.stock !== undefined) values.push(['stock', 'stock', body.stock]);
    if (body.unitPricePaise !== undefined) values.push(['unitPricePaise', 'unit_price_paise', body.unitPricePaise]);
    if (body.position !== undefined) values.push(['position', 'position', body.position]);
    if (!values.length) throw new UnprocessableEntityException('Nothing to change.');

    await this.db.mutate(async (client, audit) => {
      const sku = await this.lockSku(client, me.vendorId, skuId);
      const old = await this.variant(client, skuId, variantId);
      const params: unknown[] = [variantId];
      const sets = values.map(([, column, value]) => {
        params.push(value);
        return `${column} = $${params.length}`;
      });
      await client
        .query(`UPDATE vendor_sku_variant SET ${sets.join(', ')} WHERE id = $1`, params)
        .catch(detailRefusal);
      audit({
        action: 'vendor_sku.variant_updated',
        entityType: 'vendor_sku',
        entityId: skuId,
        branchId: sku.branch_id,
        summary: `${me.vendorName} changed a variant of ${sku.sku_code}`,
        before: { variantId, ...Object.fromEntries(values.map(([key]) => [key, old[key]])) },
        after: { variantId, ...Object.fromEntries(values.map(([key, , value]) => [key, value])) },
      });
    });
    return this.portal.sku(me.vendorId, skuId);
  }

  async removeVariant(skuId: string, variantId: string): Promise<VendorSku> {
    const me = await this.portal.reach();
    await this.db.mutate(async (client, audit) => {
      const sku = await this.lockSku(client, me.vendorId, skuId);
      const old = await this.variant(client, skuId, variantId);
      await client.query('DELETE FROM vendor_sku_variant WHERE id = $1', [variantId]).catch(detailRefusal);
      audit({
        action: 'vendor_sku.variant_removed',
        entityType: 'vendor_sku',
        entityId: skuId,
        branchId: sku.branch_id,
        summary: `${me.vendorName} removed a variant of ${sku.sku_code}`,
        before: { variantId, ...old },
      });
    });
    return this.portal.sku(me.vendorId, skuId);
  }

  // ------------------------------------------------------------------- stock

  /**
   * Units received or gone, on the SKU or one of its variants. The arithmetic
   * is the database's, in one statement, so two movements at once cannot both
   * read the same stock; one that would take it below zero is refused by the
   * constraint and nothing moves.
   */
  async changeStock(skuId: string, body: SkuStockChange): Promise<VendorSku> {
    const me = await this.portal.reach();
    await this.db.mutate(async (client, audit) => {
      const sku = await this.lockSku(client, me.vendorId, skuId);
      let before: number;
      let after: number;
      if (body.variantId) {
        const old = await this.variant(client, skuId, body.variantId);
        before = old.stock;
        const { rows } = await client
          .query<{ stock: number }>(
            'UPDATE vendor_sku_variant SET stock = stock + $2 WHERE id = $1 RETURNING stock',
            [body.variantId, body.change],
          )
          .catch(stockRefusal(before, body.change));
        after = rows[0]?.stock ?? before;
      } else {
        before = sku.stock;
        const { rows } = await client
          .query<{ stock: number }>('UPDATE vendor_sku SET stock = stock + $2 WHERE id = $1 RETURNING stock', [
            skuId,
            body.change,
          ])
          .catch(stockRefusal(before, body.change));
        after = rows[0]?.stock ?? before;
      }
      audit({
        action: 'vendor_sku.stock_changed',
        entityType: 'vendor_sku',
        entityId: skuId,
        branchId: sku.branch_id,
        summary: `${me.vendorName}: stock of ${sku.sku_code}${body.variantId ? ' (a variant)' : ''} ${before} to ${after}`,
        before: { variantId: body.variantId ?? null, stock: before },
        after: { variantId: body.variantId ?? null, stock: after, change: body.change },
      });
    });
    return this.portal.sku(me.vendorId, skuId);
  }

  // ------------------------------------------------------------------- tiers

  /**
   * Replaces the bulk tiers. Each at or below the base price, one per
   * quantity, and buying more never dearer a unit than buying fewer.
   */
  async setTiers(skuId: string, body: SkuPriceTiers): Promise<VendorSku> {
    const me = await this.portal.reach();
    const tiers = [...body.tiers].sort((a, b) => a.minQuantity - b.minQuantity);
    if (tiers.length > MAX_SKU_TIERS) throw new UnprocessableEntityException(`At most ${MAX_SKU_TIERS} tiers.`);
    for (const [i, tier] of tiers.entries()) {
      const previous = tiers[i - 1];
      if (previous && previous.minQuantity === tier.minQuantity) {
        throw new UnprocessableEntityException(`Two tiers start at ${tier.minQuantity} units.`);
      }
      if (previous && tier.unitPricePaise > previous.unitPricePaise) {
        throw new UnprocessableEntityException(
          `Buying ${tier.minQuantity} would cost more a unit than buying ${previous.minQuantity}.`,
        );
      }
    }
    await this.db.mutate(async (client, audit) => {
      const sku = await this.lockSku(client, me.vendorId, skuId);
      const base = Number(sku.unit_price_paise);
      const above = tiers.find((t) => t.unitPricePaise > base);
      if (above) {
        throw new UnprocessableEntityException(
          `A bulk tier never prices above the base: ${above.unitPricePaise} paise from ${above.minQuantity} units ` +
            `is more than ${base}.`,
        );
      }
      const { rows: old } = await client.query<{ min_quantity: number; unit_price_paise: string }>(
        'SELECT min_quantity, unit_price_paise FROM vendor_sku_price_tier WHERE sku_id = $1 ORDER BY min_quantity',
        [skuId],
      );
      await client.query('DELETE FROM vendor_sku_price_tier WHERE sku_id = $1', [skuId]);
      for (const tier of tiers) {
        await client
          .query(
            `INSERT INTO vendor_sku_price_tier (tenant_id, branch_id, vendor_id, sku_id, min_quantity, unit_price_paise)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)`,
            [sku.branch_id, me.vendorId, skuId, tier.minQuantity, tier.unitPricePaise],
          )
          .catch(detailRefusal);
      }
      audit({
        action: 'vendor_sku.tiers_set',
        entityType: 'vendor_sku',
        entityId: skuId,
        branchId: sku.branch_id,
        summary: `${me.vendorName} set ${tiers.length} bulk tier(s) on ${sku.sku_code}`,
        before: { tiers: old.map((t) => ({ minQuantity: t.min_quantity, unitPricePaise: Number(t.unit_price_paise) })) },
        after: { tiers },
      });
    });
    return this.portal.sku(me.vendorId, skuId);
  }

  // ----------------------------------------------------------------- helpers

  private tenantId(): string {
    const context = currentContext();
    if (!context?.tenantId) throw new UnauthorizedException();
    return context.tenantId;
  }

  /** The vendor's own SKU, locked. Another vendor's, and an id that names nothing, are not found. */
  private async lockSku(
    client: PoolClient,
    vendorId: string,
    skuId: string,
    lock = true,
  ): Promise<{ branch_id: string; sku_code: string; unit_price_paise: string; stock: number }> {
    const { rows } = await client.query<{
      branch_id: string;
      sku_code: string;
      unit_price_paise: string;
      stock: number;
    }>(
      `SELECT branch_id, sku_code, unit_price_paise, stock FROM vendor_sku
        WHERE id = $1 AND vendor_id = $2 ${lock ? 'FOR UPDATE' : ''}`,
      [skuId, vendorId],
    );
    const row = rows[0];
    if (!row) throw new NotFoundException('No such SKU.');
    return row;
  }

  private async image(
    client: PoolClient,
    skuId: string,
    imageId: string,
  ): Promise<{ alt_text: string; is_cover: boolean; object_key: string }> {
    const { rows } = await client.query<{ alt_text: string; is_cover: boolean; object_key: string }>(
      'SELECT alt_text, is_cover, object_key FROM vendor_sku_image WHERE id = $1 AND sku_id = $2',
      [imageId, skuId],
    );
    if (!rows[0]) throw new NotFoundException('No such photograph.');
    return rows[0];
  }

  private async variant(client: PoolClient, skuId: string, variantId: string): Promise<Record<string, unknown> & { stock: number }> {
    const { rows } = await client.query<{
      size: string | null;
      colour: string | null;
      stock: number;
      unit_price_paise: string | null;
      position: number;
    }>('SELECT size, colour, stock, unit_price_paise, position FROM vendor_sku_variant WHERE id = $1 AND sku_id = $2', [
      variantId,
      skuId,
    ]);
    const row = rows[0];
    if (!row) throw new NotFoundException('No such variant.');
    return {
      size: row.size,
      colour: row.colour,
      stock: row.stock,
      unitPricePaise: row.unit_price_paise === null ? null : Number(row.unit_price_paise),
      position: row.position,
    };
  }
}

function blank(value: string | null | undefined): string | null {
  return value?.trim() || null;
}

function detailRefusal(error: unknown): never {
  const e = error as { code?: string; message?: string; constraint?: string };
  if (e?.code === '23505') {
    if (e.constraint === 'vendor_sku_variant_once') {
      throw new ConflictException('This product already has a variant with that size and colour.');
    }
    throw new ConflictException('That would duplicate an existing record.');
  }
  if (e?.code === '23514') throw new UnprocessableEntityException(e.message ?? 'Refused by a rule.');
  throw error;
}

function stockRefusal(current: number, change: number): (error: unknown) => never {
  return (error: unknown) => {
    const e = error as { code?: string };
    if (e?.code === '23514') {
      if (current + change > 0) throw new UnprocessableEntityException('Stock is at most 1,000,000 units.');
      throw new ConflictException(`Not enough stock: ${current} in stock. Stock never goes below zero.`);
    }
    throw error;
  };
}
