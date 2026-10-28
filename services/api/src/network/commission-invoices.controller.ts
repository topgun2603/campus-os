import { Controller, Get, HttpCode, HttpStatus, Injectable, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { DatabaseService } from '../database/database.service';
import { currentContext } from '../database/tenant-context';
import { OpenTenant } from '../open/open-tenant';
import { CommissionInvoice, CommissionInvoiceSweep } from '../payments/commission-invoices.dto';
import { CommissionInvoicesService } from '../payments/commission-invoices.service';
import { PlatformPermissionGuard, RequirePlatformPermission } from '../platform/platform-permission';
import { COMMISSION_MODULE } from './commission-rates.service';

/** How many sales one sweep looks at, newest first. */
const SWEEP_LIMIT = 500;

/**
 * Catches up the platform's commission documents (S2-PAY-15).
 *
 * Every capture and every refund already writes them as it happens. This is
 * for whatever that missed - the platform's database unreachable for a moment,
 * a seller's GSTIN recorded after the sale, the platform's own GSTIN recorded
 * after the first sales. The sales are found from the learners' purchases in
 * the open tenant, which carry the seller's tenant id and order id we wrote
 * (ADR-0014); each is brought up to date from the seller's own order.
 */
@Injectable()
export class CommissionInvoiceSweepService {
  constructor(
    private readonly db: DatabaseService,
    private readonly open: OpenTenant,
    private readonly invoices: CommissionInvoicesService,
  ) {}

  async sweep(): Promise<CommissionInvoiceSweep> {
    const open = await this.open.ids();
    const sales = await this.db.withTenant(open.tenantId, async (client) => {
      const { rows } = await client.query<{ seller_tenant_id: string; seller_order_id: string }>(
        `SELECT seller_tenant_id, seller_order_id FROM network_purchase
          WHERE status <> 'failed'
          ORDER BY created_at DESC
          LIMIT ${SWEEP_LIMIT}`,
      );
      return rows;
    });

    const result: CommissionInvoiceSweep = { checked: 0, issued: 0, credited: 0, held: [] };
    for (const sale of sales) {
      result.checked += 1;
      const outcomes = await this.invoices.sync(sale.seller_tenant_id, sale.seller_order_id);
      for (const outcome of outcomes) {
        if (outcome === 'issued') result.issued += 1;
        if (outcome === 'credited') result.credited += 1;
        if (outcome === 'seller_gstin' || outcome === 'platform_gstin') {
          result.held.push({ sellerTenantId: sale.seller_tenant_id, orderId: sale.seller_order_id, reason: outcome });
        }
      }
    }
    return result;
  }
}

/**
 * The platform's commission invoices to every seller, for its own people:
 * R on network_commission reads them, A sweeps for any a failure left behind.
 * A permission row in the platform tenant, never the operator role's name.
 */
@ApiTags('platform')
@Controller({ path: 'platform/network/commission/invoices', version: '1' })
@UseGuards(PlatformPermissionGuard)
export class CommissionInvoicesPlatformController {
  constructor(
    private readonly invoices: CommissionInvoicesService,
    private readonly sweeper: CommissionInvoiceSweepService,
  ) {}

  @Get()
  @RequirePlatformPermission({ module: COMMISSION_MODULE, level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listPlatformCommissionInvoices',
    summary: 'Every commission invoice the platform has issued to a seller, with its credit notes',
  })
  @ApiOkResponse({ type: [CommissionInvoice] })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding network_commission.' })
  list(): Promise<CommissionInvoice[]> {
    return this.invoices.all(currentContext()!.tenantId);
  }

  @Post('sweep')
  @HttpCode(HttpStatus.OK)
  @RequirePlatformPermission({ module: COMMISSION_MODULE, level: 'A' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'sweepPlatformCommissionInvoices',
    summary: 'Issue any commission invoice or credit note a capture or refund did not',
    description:
      'Safe to run at any time: each sale is invoiced once and credited once. Says which sales ' +
      'are held, and why - a seller with no GSTIN, or the platform with none recorded.',
  })
  @ApiOkResponse({ type: CommissionInvoiceSweep })
  @ApiForbiddenResponse({ description: 'Not a platform operator holding A on network_commission.' })
  sweep(): Promise<CommissionInvoiceSweep> {
    return this.sweeper.sweep();
  }
}
