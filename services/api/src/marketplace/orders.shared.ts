import type { PoolClient } from 'pg';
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
}

/** The lines of these orders, in the transaction's tenant, grouped by order. */
export async function linesOf(client: PoolClient, orderIds: string[]): Promise<Map<string, OrderLine[]>> {
  const grouped = new Map<string, OrderLine[]>();
  if (!orderIds.length) return grouped;
  const { rows } = await client.query<LineRow>(
    `SELECT order_id, sku_code, description, hsn, quantity, unit_price_paise, taxable_paise, gst_rate_bp,
            gst_paise, total_paise
       FROM store_order_line
      WHERE order_id = ANY($1::uuid[])
      ORDER BY created_at, id`,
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
