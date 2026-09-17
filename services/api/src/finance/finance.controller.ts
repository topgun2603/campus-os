import { Controller, Get, Query, Req, UnauthorizedException } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { FinanceService } from './finance.service';
import {
  CollectionSummary,
  FinanceQuery,
  OutstandingPage,
  OutstandingQuery,
  SettlementSummary,
} from './finance.dto';

/**
 * Three endpoints rather than one finance blob.
 *
 * They are asked at different moments by different people: a head asks for
 * the collection summary every morning, an accounts clerk works from the
 * outstanding list all day, and settlements are reconciled against a bank
 * statement once a week. One endpoint returning all three would make the
 * cheapest question pay for the most expensive one.
 *
 * All three are gated on invoicing_payments, which is the module a school
 * grants to its accounts staff and withholds from its teachers - and the
 * outstanding list is additionally narrowed to the students the caller may
 * see, so a class teacher with the module granted sees their own class's
 * arrears rather than the school's.
 */
@ApiTags('finance')
@Controller({ path: 'finance', version: '1' })
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('collection')
  @RequirePermission({ module: 'invoicing_payments', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getCollectionSummary',
    summary: 'Billed, collected and outstanding for an academic year',
    description:
      'Computed by the database over every matching invoice, not over a page of them. ' +
      'Void invoices are excluded: a voided invoice is one the school decided should not ' +
      'have existed, and leaving it in makes the collection rate look worse than it is ' +
      'and the arrears a debt nobody owes.',
  })
  @ApiOkResponse({ type: CollectionSummary })
  @ApiForbiddenResponse({ description: 'No read access to invoicing and payments.' })
  collection(@Query() query: FinanceQuery, @Req() request: Request): Promise<CollectionSummary> {
    const { tenantId, userId } = who(request);
    return this.finance.collection(tenantId, userId, query);
  }

  @Get('outstanding')
  @RequirePermission({ module: 'invoicing_payments', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getOutstanding',
    summary: 'Who owes what, biggest debt first',
    description:
      'Grouped by student rather than by invoice, because the call an accounts clerk ' +
      'makes is to a family and not to a document. Paged and sorted by the server: ' +
      'ordering one page of twenty out of ninety-six would look like a sort and not be ' +
      'one. The totals describe the whole result, not the page.',
  })
  @ApiOkResponse({ type: OutstandingPage })
  @ApiForbiddenResponse({ description: 'No read access to invoicing and payments.' })
  outstanding(@Query() query: OutstandingQuery, @Req() request: Request): Promise<OutstandingPage> {
    const { tenantId, userId } = who(request);
    return this.finance.outstanding(tenantId, userId, query);
  }

  @Get('settlements')
  @RequirePermission({ module: 'invoicing_payments', level: 'R' })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getSettlements',
    summary: 'Where the money is, in the escrow sense',
    description:
      'Funds never rest with the platform - the aggregator splits at settlement - so ' +
      'collected from a parent and arrived in the school account are different facts. ' +
      'The gap between them is what a bursar reconciles against a bank statement. The ' +
      'provider is reported only when the data has exactly one; DEC-02 is still open and ' +
      'nothing here assumes its answer.',
  })
  @ApiOkResponse({ type: SettlementSummary })
  @ApiForbiddenResponse({ description: 'No read access to invoicing and payments.' })
  settlements(@Query() query: FinanceQuery, @Req() request: Request): Promise<SettlementSummary> {
    const { tenantId } = who(request);
    return this.finance.settlements(tenantId, query);
  }
}

/** The signed-in person, or a 401 rather than a query with no tenant in it. */
function who(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
