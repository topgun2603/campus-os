import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import type { PlatformModule } from '../platform/platform-permission';
import type { VendorOrder } from './marketplace.dto';
import { linesOf, shipTo } from './orders.shared';
import { schoolNames } from './vendors.service';

/** The vendor's own people's cell (0155). */
export const VENDOR_PORTAL_MODULE = 'vendor_portal' satisfies PlatformModule;

/**
 * What a vendor sees of its orders (S4-MKT-01, ADR-0022).
 *
 * The cell (vendor_portal R) lets a platform-tenant user into this route; the
 * vendor_user link decides whose orders. A user linked to no vendor holds the
 * cell and sees nothing - refused, rather than shown an empty list that looks
 * like a vendor with no sales.
 *
 * Orders are the schools' rows. They are read one school at a time, in a
 * transaction scoped to that school, under its own tenant policy, and only at
 * schools the platform ever approved this vendor for - so the vendor id is a
 * filter inside a school's own rows, never a key into all of them. Nothing
 * here is SECURITY DEFINER.
 *
 * The projection is the delivery minimum (C6's spirit, written down in
 * ADR-0022): what to send, where, to whom by name and phone, and what the
 * vendor is paid. Not the buyer's account, not the child, not the class, and
 * not an order that has not been paid for.
 */
@Injectable()
export class VendorPortalService {
  constructor(private readonly db: DatabaseService) {}

  async orders(): Promise<VendorOrder[]> {
    const { vendorId, schools } = await this.reach();
    const all: VendorOrder[] = [];
    for (const [schoolId, schoolName] of schools) {
      all.push(...(await this.atSchool(schoolId, schoolName, vendorId, null)));
    }
    return all.sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? '') || a.id.localeCompare(b.id));
  }

  async order(id: string): Promise<VendorOrder> {
    const { vendorId, schools } = await this.reach();
    for (const [schoolId, schoolName] of schools) {
      const found = await this.atSchool(schoolId, schoolName, vendorId, id);
      if (found[0]) return found[0];
    }
    // Another vendor's order, an unpaid one and an id that names nothing are the same answer.
    throw new NotFoundException('No such order.');
  }

  /** The caller's vendor, and every school it was ever approved for (orders outlive a revocation). */
  private async reach(): Promise<{ vendorId: string; schools: Map<string, string | null> }> {
    const context = currentContext();
    if (!context?.userId) throw new UnauthorizedException();
    const userId = context.userId;
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ vendor_id: string }>(
        'SELECT vendor_id FROM vendor_user WHERE user_id = $1 AND revoked_at IS NULL',
        [userId],
      );
      const vendorId = rows[0]?.vendor_id;
      if (!vendorId) throw new ForbiddenException('This account acts for no vendor.');
      const { rows: approved } = await client.query<{ school_id: string }>(
        'SELECT school_id FROM vendor_school WHERE vendor_id = $1 ORDER BY created_at, id',
        [vendorId],
      );
      const names = await schoolNames(client);
      return {
        vendorId,
        schools: new Map(approved.map((r) => [r.school_id, names.get(r.school_id) ?? null])),
      };
    });
  }

  private atSchool(
    schoolId: string,
    schoolName: string | null,
    vendorId: string,
    orderId: string | null,
  ): Promise<VendorOrder[]> {
    return this.db.withTenant(schoolId, async (client) => {
      const { rows } = await client.query<VendorOrderRow>(
        `SELECT o.id, o.status, o.ship_to_name, o.ship_to_phone, o.ship_to_address, o.ship_to_pincode,
                o.supply_type, o.place_of_supply_state_code, o.taxable_paise, o.gst_paise, o.total_paise,
                o.commission_paise + o.commission_gst_paise AS platform_leg_paise, o.vendor_leg_paise,
                o.escrow_state, o.paid_at
           FROM store_order o
          WHERE o.vendor_id = $1
            AND o.status <> 'pending_payment'
            AND ($2::uuid IS NULL OR o.id = $2::uuid)
          ORDER BY o.paid_at DESC NULLS LAST, o.id
          LIMIT 500`,
        [vendorId, orderId],
      );
      const lines = await linesOf(
        client,
        rows.map((r) => r.id),
      );
      return rows.map((r) => ({
        id: r.id,
        schoolId,
        schoolName,
        status: r.status,
        shipTo: shipTo(r),
        supplyType: r.supply_type,
        placeOfSupplyStateCode: r.place_of_supply_state_code,
        taxablePaise: Number(r.taxable_paise),
        gstPaise: Number(r.gst_paise),
        totalPaise: Number(r.total_paise),
        platformLegPaise: Number(r.platform_leg_paise),
        vendorLegPaise: Number(r.vendor_leg_paise),
        escrowState: r.escrow_state,
        lines: lines.get(r.id) ?? [],
        paidAt: r.paid_at?.toISOString() ?? null,
      }));
    });
  }
}

interface VendorOrderRow {
  id: string;
  status: string;
  ship_to_name: string;
  ship_to_phone: string;
  ship_to_address: string;
  ship_to_pincode: string;
  supply_type: string;
  place_of_supply_state_code: string;
  taxable_paise: string;
  gst_paise: string;
  total_paise: string;
  platform_leg_paise: string;
  vendor_leg_paise: string;
  escrow_state: string;
  paid_at: Date | null;
}
