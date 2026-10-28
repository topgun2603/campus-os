import { Controller, Get, Param, ParseUUIDPipe, UnauthorizedException } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { currentContext } from '../database/tenant-context';
import { CommissionInvoice } from './commission-invoices.dto';
import { CommissionInvoicesService } from './commission-invoices.service';

/**
 * A seller's tax invoices from the platform for its commission on network
 * sales, and the credit notes against them (S2-PAY-15, ADR-0015).
 *
 * The documents are the platform's, kept in the platform tenant. The seller
 * is whoever is signed in - the tenant id comes from the verified token, never
 * from the request - so a school reads its own and no other's. Finance only:
 * R on invoicing_payments through a grant that names no scope, as for the
 * school's payouts; a parent's R narrowed to their children reads nothing here.
 *
 * Data, not a page. The printed invoice waits for the render service, as
 * every other invoice's PDF does (S2-API-04).
 */
@ApiTags('payments')
@Controller({ path: 'finance/commission-invoices', version: '1' })
export class CommissionInvoicesController {
  constructor(private readonly invoices: CommissionInvoicesService) {}

  @Get()
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listCommissionInvoices',
    summary: 'The platform’s tax invoices to this school for its network commission, with credit notes',
    description:
      'One per network sale that paid a commission: the platform’s GSTIN and the school’s, the ' +
      'place of supply (the school’s state), the SAC, and the CGST and SGST or IGST split. A ' +
      'refunded sale carries the credit note that reverses its commission.',
  })
  @ApiOkResponse({ type: [CommissionInvoice] })
  @ApiForbiddenResponse({ description: 'No unscoped read access to invoicing and payments.' })
  list(): Promise<CommissionInvoice[]> {
    return this.invoices.forSeller(tenant());
  }

  @Get(':id')
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getCommissionInvoice', summary: 'One of the platform’s commission invoices to this school' })
  @ApiOkResponse({ type: CommissionInvoice })
  @ApiNotFoundResponse({ description: 'No such invoice to this school - another school’s is the same answer.' })
  one(@Param('id', ParseUUIDPipe) id: string): Promise<CommissionInvoice> {
    return this.invoices.oneForSeller(tenant(), id);
  }
}

function tenant(): string {
  const context = currentContext();
  if (!context?.userId) throw new UnauthorizedException('Sign-in required.');
  return context.tenantId;
}
