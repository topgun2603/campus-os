import type { PoolClient } from 'pg';
import type { SkuImage, SkuPriceTier, SkuSpecification, SkuVariant } from './marketplace.dto';
import { withGst } from './orders.shared';

/**
 * A SKU's product detail (S4-MKT-05): its photographs, variants and bulk
 * tiers, read for a page of SKUs at once - three queries, not three per SKU.
 * Shared by the vendor portal, which sees everything of its own, and the open
 * storefront, which is given less (see ShopService).
 *
 * Read in whatever tenant the caller's transaction is scoped to: the platform
 * tenant, where these rows live, under its own policy.
 */
export interface SkuDetail {
  images: SkuImage[];
  variants: SkuVariant[];
  tiers: SkuPriceTier[];
}

export interface SkuPricing {
  unitPricePaise: number;
  gstRateBp: number;
}

export async function skuDetails(
  client: PoolClient,
  skus: Map<string, SkuPricing>,
  imagePath: (skuId: string, imageId: string) => string,
): Promise<Map<string, SkuDetail>> {
  const ids = [...skus.keys()];
  const out = new Map<string, SkuDetail>(ids.map((id) => [id, { images: [], variants: [], tiers: [] }]));
  if (!ids.length) return out;

  const { rows: images } = await client.query<{
    id: string;
    sku_id: string;
    position: number;
    is_cover: boolean;
    alt_text: string;
    content_type: string;
    width: number;
    height: number;
  }>(
    `SELECT id, sku_id, position, is_cover, alt_text, content_type, width, height
       FROM vendor_sku_image WHERE sku_id = ANY($1::uuid[]) ORDER BY sku_id, position, id`,
    [ids],
  );
  for (const r of images) {
    out.get(r.sku_id)?.images.push({
      id: r.id,
      position: r.position,
      cover: r.is_cover,
      altText: r.alt_text,
      contentType: r.content_type,
      width: r.width,
      height: r.height,
      path: imagePath(r.sku_id, r.id),
    });
  }

  const { rows: variants } = await client.query<{
    id: string;
    sku_id: string;
    size: string | null;
    colour: string | null;
    stock: number;
    unit_price_paise: string | null;
    position: number;
  }>(
    `SELECT id, sku_id, size, colour, stock, unit_price_paise, position
       FROM vendor_sku_variant WHERE sku_id = ANY($1::uuid[])
      ORDER BY sku_id, position, size NULLS FIRST, colour NULLS FIRST, id`,
    [ids],
  );
  for (const r of variants) {
    const sku = skus.get(r.sku_id);
    if (!sku) continue;
    const own = r.unit_price_paise === null ? null : Number(r.unit_price_paise);
    const effective = own ?? sku.unitPricePaise;
    out.get(r.sku_id)?.variants.push({
      id: r.id,
      size: r.size,
      colour: r.colour,
      stock: r.stock,
      unitPricePaise: own,
      effectiveUnitPricePaise: effective,
      unitTotalPaise: withGst(effective, sku.gstRateBp),
      position: r.position,
    });
  }

  const { rows: tiers } = await client.query<{ sku_id: string; min_quantity: number; unit_price_paise: string }>(
    `SELECT sku_id, min_quantity, unit_price_paise
       FROM vendor_sku_price_tier WHERE sku_id = ANY($1::uuid[]) ORDER BY sku_id, min_quantity`,
    [ids],
  );
  for (const r of tiers) {
    const sku = skus.get(r.sku_id);
    if (!sku) continue;
    const price = Number(r.unit_price_paise);
    out.get(r.sku_id)?.tiers.push({
      minQuantity: r.min_quantity,
      unitPricePaise: price,
      unitTotalPaise: withGst(price, sku.gstRateBp),
    });
  }
  return out;
}

/** What can be sold: the variants' stock when there are variants, else the SKU's own. */
export function totalStock(ownStock: number, detail: SkuDetail): number {
  return detail.variants.length ? detail.variants.reduce((sum, v) => sum + v.stock, 0) : ownStock;
}

/** A specifications column as the API gives it: name/value pairs, nothing else. */
export function specificationsOf(value: unknown): SkuSpecification[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is { name: unknown; value: unknown } => typeof v === 'object' && v !== null)
    .map((v) => ({ name: String(v.name ?? ''), value: String(v.value ?? '') }))
    .filter((v) => v.name && v.value);
}

/** Trimmed, and a blank line dropped: what is stored. */
export function cleanSpecifications(list: SkuSpecification[]): SkuSpecification[] {
  return list
    .map((s) => ({ name: s.name.trim(), value: s.value.trim() }))
    .filter((s) => s.name && s.value);
}
