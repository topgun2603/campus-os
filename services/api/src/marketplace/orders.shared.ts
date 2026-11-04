import type { PoolClient } from 'pg';
import type { DatabaseService } from '../database/database.service';
import type { OrderLine, ShipTo } from './marketplace.dto';

export interface LineRow {
  order_id: string;
  sku_code: string;
  description: string;
  hsn: string;
  quantity: number;
  unit_price_paise: string;
  taxable_paise: string;
  gst_rate_bp: number;
  gst_paise: string;
  total_paise: string;
  variant_label: string | null;
  print_job: Record<string, unknown> | null;
  file_id: string | null;
  file_name: string | null;
  page_count: number | null;
}

/** The lines of these orders, in the transaction's tenant, grouped by order. */
export async function linesOf(client: PoolClient, orderIds: string[]): Promise<Map<string, OrderLine[]>> {
  const grouped = new Map<string, OrderLine[]>();
  if (!orderIds.length) return grouped;
  const { rows } = await client.query<LineRow>(
    `SELECT l.order_id, l.sku_code, l.description, l.hsn, l.quantity, l.unit_price_paise, l.taxable_paise, l.gst_rate_bp,
            l.gst_paise, l.total_paise, l.variant_label, l.print_job, f.id AS file_id, f.file_name, f.page_count
       FROM store_order_line l
       LEFT JOIN print_file f ON f.id = l.print_file_id
      WHERE l.order_id = ANY($1::uuid[])
      ORDER BY l.created_at, l.id`,
    [orderIds],
  );
  for (const row of rows) {
    const list = grouped.get(row.order_id) ?? [];
    list.push({
      skuCode: row.sku_code,
      description: row.description,
      hsn: row.hsn,
      quantity: row.quantity,
      unitPricePaise: Number(row.unit_price_paise),
      taxablePaise: Number(row.taxable_paise),
      gstRateBp: row.gst_rate_bp,
      gstPaise: Number(row.gst_paise),
      totalPaise: Number(row.total_paise),
      ...(row.print_job ? { print: { fileId: row.file_id, fileName: row.file_name, filePages: row.page_count, label: row.variant_label ?? '', job: row.print_job } } : {}),
    });
    grouped.set(row.order_id, list);
  }
  return grouped;
}

export function shipTo(row: {
  ship_to_name: string;
  ship_to_phone: string;
  ship_to_address: string;
  ship_to_pincode: string;
}): ShipTo {
  return {
    name: row.ship_to_name,
    phone: row.ship_to_phone,
    address: row.ship_to_address,
    pincode: row.ship_to_pincode,
  };
}

/** A GST-inclusive unit price, rounded half up on the line as the order line does. */
export function withGst(paise: number, rateBp: number): number {
  return paise + Math.floor((paise * rateBp + 5000) / 10000);
}

/** Every tenant that can hold marketplace orders: the open tenant and any school. */
export async function buyerTenants(db: DatabaseService, open: { tenantId: string }): Promise<string[]> {
  const platformId = await db.platformTenantId();
  if (!platformId) return [open.tenantId];
  const schools = await db.withTenant(platformId, async (client) => {
    const { rows } = await client.query<{ id: string }>('SELECT id FROM app_platform_school_roster()');
    return rows.map((r) => r.id);
  });
  return [open.tenantId, ...schools.filter((id) => id !== open.tenantId)];
}
