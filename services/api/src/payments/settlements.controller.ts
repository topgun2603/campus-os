import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { SettlementsService } from './settlements.service';
import {
  ImportQuery,
  ImportResult,
  PayoutAccount,
  Settlement,
  SetPayoutAccount,
} from './settlements.dto';

/**
 * Whether the money reached the school.
 *
 * One leg, per `ADR-0009`, so nothing here splits anything. Reading is
 * `R`; setting where the money goes and importing what arrived are both
 * `A`, and the first of those is the most consequential write in this
 * API - changing a school's payout account is the single most valuable
 * thing an attacker could do here.
 *
 * Every route here is about the school's money as a whole - its payouts and
 * the account they go to - and about no one child, so each needs its level
 * through a grant that names no scope (S2-PAY-10). The parent preset holds R
 * on invoicing_payments narrowed to its own children; that reads their bills
 * and receipts, and not the school's payouts or its linked account.
 */
@ApiTags('payments')
@Controller({ path: 'settlements', version: '1' })
export class SettlementsController {
  constructor(private readonly settlements: SettlementsService) {}

  @Get('account')
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPayoutAccount',
    summary: 'Where this school’s fees settle',
    description:
      'Null where nobody has finished onboarding the school with the aggregator, which ' +
      'is a state worth being able to see: fees can be collected before a payout ' +
      'account exists, and they sit with the aggregator until one does.',
  })
  @ApiOkResponse({ type: PayoutAccount })
  account(): Promise<PayoutAccount | null> {
    return this.settlements.account();
  }

  @Put('account')
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'setPayoutAccount',
    summary: 'Record the linked account a school settles to',
    description:
      'The account itself is created by onboarding the school with the aggregator - ' +
      'KYC and paperwork, the same shape as registering a DLT sender - and this ' +
      'records the resulting id. No bank details are stored here; the aggregator ' +
      'holds those, and the label is for a person to recognise which account is meant. ' +
      'The audit event names the account before and after, because "somebody changed ' +
      'the payout account" is not an audit trail.',
  })
  @ApiOkResponse({ type: PayoutAccount })
  setAccount(@Body() body: SetPayoutAccount): Promise<PayoutAccount> {
    return this.settlements.setAccount(body);
  }

  @Post('import')
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'importSettlements',
    summary: 'Ask the aggregator what it has paid out, and write it down',
    description:
      'Two calls, because two things are published: the payouts, and separately the ' +
      'report saying which payments were in each. Both are needed - the first alone ' +
      'tells a school money arrived without telling them what it was. Payments matched ' +
      'into a payout move from held to settled. Where a payout’s total does not agree ' +
      'with the payments matched into it, the payout is recorded, the disagreement is ' +
      'reported, and nothing is adjusted.',
  })
  @ApiOkResponse({ type: ImportResult })
  @ApiUnprocessableEntityResponse({ description: 'No payout account recorded yet.' })
  import(@Query() query: ImportQuery): Promise<ImportResult> {
    return this.settlements.importSettlements(query.days ?? 7);
  }

  @Get()
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listSettlements',
    summary: 'What has reached the bank, most recent first',
  })
  @ApiOkResponse({ type: [Settlement] })
  list(): Promise<Settlement[]> {
    return this.settlements.list();
  }

  @Get(':id')
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getSettlement',
    summary: 'One payout, and whether it agrees with what we collected',
  })
  @ApiOkResponse({ type: Settlement })
  @ApiNotFoundResponse({ description: 'No such settlement.' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<Settlement> {
    return this.settlements.get(id);
  }
}
