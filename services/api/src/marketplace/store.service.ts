import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { CatalogueEntry, CatalogueItem, OfferedSku, PutCatalogueItem, StoreOrder } from './marketplace.dto';
import { linesOf, shipTo, withGst } from './orders.shared';

export const STORE_MODULE = 'school_store';

/**
 * A school's store (S4-MKT-01, ADR-0022): what the platform lets it offer,
 * what it chooses to put on sale at each campus, and the orders its parents
 * place.
 *
 * A SKU is shown to a parent only while four facts hold at once, and none of
 * them is copied into the school: the vendor is approved, the platform has
 * approved it for THIS school, the SKU is active - all three read from the
 * platform tenant, in a transaction scoped to it, filtered to this school -
 * and the school has it on sale at the campus. Suspend a vendor and its SKUs
 * leave every catalogue on the next read; reinstate it and they come back.
 *
 * Orders are the school's rows. A grant narrowed to one's own children reads
 * the caller's own orders and no other family's; a grant with no scope that
 * carries the cell reads every order at the campuses it covers. Rows, not
 * roles: nothing here names a role.
 */
@Injectable()
export class StoreService {
  constructor(private readonly db: DatabaseService) {}

  /** Every live SKU the platform has approved for this school: what it may choose from. */
  async offer(schoolId: string): Promise<OfferedSku[]> {
    return [...(await this.live(schoolId)).values()];
  }

  /** What a parent at this campus is shown. */
  async catalogue(schoolId: string, branchId: string): Promise<CatalogueItem[]> {
    const live = await this.live(schoolId);
    const chosen = await this.db.withTenant(schoolId, async (client) => {
      await mustBeCampus(client, branchId);
      const { rows } = await client.query<{ id: string; sku_id: string }>(
        `SELECT id, sku_id FROM store_catalogue_item
          WHERE branch_id = $1 AND on_sale
          ORDER BY created_at, id`,
        [branchId],
      );
      return rows;
    });
    const items: CatalogueItem[] = [];
    for (const row of chosen) {
      const sku = live.get(row.sku_id);
      if (sku) items.push({ ...sku, id: row.id, branchId });
    }
    return items.sort((a, b) => a.vendorName.localeCompare(b.vendorName) || a.name.localeCompare(b.name));
  }

  /** Puts one SKU on sale at a campus, or takes it off. */
  async put(schoolId: string, actor: { userId: string; label: string }, body: PutCatalogueItem): Promise<CatalogueEntry> {
    const live = await this.live(schoolId);
    const sku = live.get(body.skuId);
    if (body.onSale && !sku) {
      // An unapproved vendor's SKU, a suspended vendor's, a retired SKU and an id
      // that names nothing are one answer: not something this school may offer.
      throw new UnprocessableEntityException('That SKU is not one the platform offers this school.');
    }
    return this.db.mutate(async (client, audit) => {
      await mustBeCampus(client, body.branchId);
      const { rows: existing } = await client.query<{ id: string; on_sale: boolean; vendor_id: string }>(
        'SELECT id, on_sale, vendor_id FROM store_catalogue_item WHERE branch_id = $1 AND sku_id = $2 FOR UPDATE',
        [body.branchId, body.skuId],
      );
      const before = existing[0];
      if (!before && !sku) throw new NotFoundException('That SKU is not in this campus’s catalogue.');
      if (before && before.on_sale === body.onSale) {
        throw new ConflictException(body.onSale ? 'Already on sale at this campus.' : 'Already off sale at this campus.');
      }

      let id: string;
      if (before) {
        await client.query(
          'UPDATE store_catalogue_item SET on_sale = $2, added_by = $3, added_by_label = $4 WHERE id = $1',
          [before.id, body.onSale, actor.userId, actor.label],
        );
        id = before.id;
      } else if (sku) {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO store_catalogue_item (tenant_id, branch_id, vendor_id, sku_id, on_sale, added_by, added_by_label)
           VALUES (app_current_tenant_id(), $1, $2, $3, true, $4, $5) RETURNING id`,
          [body.branchId, sku.vendorId, body.skuId, actor.userId, actor.label],
        );
        const made = rows[0];
        if (!made) throw new ConflictException('The catalogue item could not be recorded.');
        id = made.id;
      } else {
        throw new NotFoundException('That SKU is not in this campus’s catalogue.');
      }

      audit({
        action: body.onSale ? 'store.item_on_sale' : 'store.item_off_sale',
        entityType: 'store_catalogue_item',
        entityId: id,
        branchId: body.branchId,
        summary: sku
          ? `${sku.name} (${sku.vendorName}) ${body.onSale ? 'put on sale' : 'taken off sale'}`
          : 'Taken off sale',
        before: before ? { onSale: before.on_sale } : null,
        after: { onSale: body.onSale, skuId: body.skuId },
      });
      return { id, branchId: body.branchId, skuId: body.skuId, onSale: body.onSale, visible: body.onSale && !!sku };
    });
  }

  async orders(schoolId: string, userId: string): Promise<StoreOrder[]> {
    const office = await this.officeReach(schoolId, userId);
    return this.db.withTenant(schoolId, async (client) => {
      const { rows } = await client.query<OrderRow>(
        `SELECT ${ORDER_COLUMNS} FROM store_order o
          WHERE ${REACH}
          ORDER BY o.created_at DESC, o.id
          LIMIT 200`,
        [userId, office.everyone, office.branchIds, null],
      );
      const lines = await linesOf(
        client,
        rows.map((r) => r.id),
      );
      return rows.map((r) => toOrder(r, lines.get(r.id) ?? []));
    });
  }

  async order(schoolId: string, userId: string, id: string): Promise<StoreOrder> {
    const office = await this.officeReach(schoolId, userId);
    return this.db.withTenant(schoolId, async (client) => {
      const { rows } = await client.query<OrderRow>(
        `SELECT ${ORDER_COLUMNS} FROM store_order o WHERE ${REACH}`,
        [userId, office.everyone, office.branchIds, id],
      );
      const row = rows[0];
      // Another family's order and an id that names nothing are one answer.
      if (!row) throw new NotFoundException('No such order.');
      const lines = await linesOf(client, [row.id]);
      return toOrder(row, lines.get(row.id) ?? []);
    });
  }

  /**
   * The live SKUs the platform offers this school, keyed by SKU id. Read in
   * the platform tenant, filtered to this school; nothing else of the
   * platform's comes back.
   */
  private async live(schoolId: string): Promise<Map<string, OfferedSku>> {
    const platformId = await this.db.platformTenantId();
    if (!platformId) return new Map();
    const rows = await this.db.withTenant(platformId, async (client) => {
      const { rows } = await client.query<SkuRow>(
        `SELECT s.id AS sku_id, s.vendor_id, v.display_name, s.sku_code, s.name, s.category, s.variant, s.hsn,
                s.gst_rate_bp, s.unit_price_paise
           FROM vendor_sku s
           JOIN vendor v ON v.id = s.vendor_id
           JOIN vendor_school vs ON vs.vendor_id = v.id AND vs.school_id = $1 AND vs.state = 'active'
          WHERE v.kyc_state = 'approved'
            AND s.state = 'active'
          ORDER BY v.display_name, s.name, s.id`,
        [schoolId],
      );
      return rows;
    });
    return new Map(
      rows.map((r) => {
        const unit = Number(r.unit_price_paise);
        return [
          r.sku_id,
          {
            skuId: r.sku_id,
            vendorId: r.vendor_id,
            vendorName: r.display_name,
            skuCode: r.sku_code,
            name: r.name,
            category: r.category as OfferedSku['category'],
            variant: r.variant,
            hsn: r.hsn,
            gstRateBp: r.gst_rate_bp,
            unitPricePaise: unit,
            unitTotalPaise: withGst(unit, r.gst_rate_bp),
          },
        ];
      }),
    );
  }

  /**
   * The campuses whose orders the caller reads whole: those of a live grant
   * that names no scope and carries school_store. A grant narrowed to own
   * children (a parent's) reaches no campus, and its holder reads their own.
   */
  private async officeReach(schoolId: string, userId: string): Promise<{ everyone: boolean; branchIds: string[] }> {
    return this.db.withTenant(schoolId, async (client) => {
      const { rows } = await client.query<{ everyone: boolean | null; branch_ids: string[] | null }>(
        `SELECT bool_or(g.branch_id IS NULL) AS everyone,
                array_agg(g.branch_id) FILTER (WHERE g.branch_id IS NOT NULL) AS branch_ids
           FROM role_grant g
           JOIN role_permission p ON p.role_id = g.role_id AND p.tenant_id = g.tenant_id
          WHERE g.user_id = $1
            AND p.module = $2
            AND g.scope IS NULL
            AND app_tenant_has_module(g.tenant_id, p.module)
            AND g.valid_from <= now()
            AND (g.valid_until IS NULL OR g.valid_until > now())`,
        [userId, STORE_MODULE],
      );
      return { everyone: rows[0]?.everyone === true, branchIds: rows[0]?.branch_ids ?? [] };
    });
  }
}

/** $1 caller, $2 the office reaches every campus, $3 the campuses it reaches, $4 one order. */
const REACH = `(o.buyer_user_id = $1 OR $2::boolean OR o.branch_id = ANY($3::uuid[]))
  AND ($4::uuid IS NULL OR o.id = $4::uuid)`;

const ORDER_COLUMNS = `o.id, o.branch_id, o.vendor_id, o.supplier_legal_name, o.supplier_gstin, o.supply_type,
  o.status, o.for_student_id, o.ship_to_name, o.ship_to_phone, o.ship_to_address, o.ship_to_pincode,
  o.taxable_paise, o.gst_paise, o.total_paise, o.created_at`;

interface OrderRow {
  id: string;
  branch_id: string;
  vendor_id: string;
  supplier_legal_name: string;
  supplier_gstin: string;
  supply_type: string;
  status: string;
  for_student_id: string | null;
  ship_to_name: string;
  ship_to_phone: string;
  ship_to_address: string;
  ship_to_pincode: string;
  taxable_paise: string;
  gst_paise: string;
  total_paise: string;
  created_at: Date;
}

interface SkuRow {
  sku_id: string;
  vendor_id: string;
  display_name: string;
  sku_code: string;
  name: string;
  category: string;
  variant: string | null;
  hsn: string;
  gst_rate_bp: number;
  unit_price_paise: string;
}

function toOrder(r: OrderRow, lines: StoreOrder['lines']): StoreOrder {
  return {
    id: r.id,
    branchId: r.branch_id,
    vendorId: r.vendor_id,
    supplierLegalName: r.supplier_legal_name,
    supplierGstin: r.supplier_gstin,
    supplyType: r.supply_type,
    status: r.status,
    forStudentId: r.for_student_id,
    shipTo: shipTo(r),
    taxablePaise: Number(r.taxable_paise),
    gstPaise: Number(r.gst_paise),
    totalPaise: Number(r.total_paise),
    lines,
    createdAt: r.created_at.toISOString(),
  };
}

async function mustBeCampus(client: PoolClient, branchId: string): Promise<void> {
  const { rowCount } = await client.query('SELECT 1 FROM branch WHERE id = $1', [branchId]);
  // Another school's campus and a made-up id are the same answer.
  if (!rowCount) throw new ForbiddenException('Not permitted at this campus.');
}
