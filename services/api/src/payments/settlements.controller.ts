import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermission } from '../authz/permission.decorator';
import { PayoutProposalsService } from './payout-proposals.service';
import { SettlementsService } from './settlements.service';
import {
  ImportQuery,
  ImportResult,
  PayoutAccount,
  PayoutAccountProposal,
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
  constructor(
    private readonly settlements: SettlementsService,
    private readonly proposals: PayoutProposalsService,
  ) {}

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
      'The platform operators’ onboarding path: from a support session it records any ' +
      'account. A school’s own staff may only correct the label of the account already ' +
      'recorded, or lower its status; naming a different one, or making it active, needs ' +
      'a proposal and a second approver. Either way, active is accepted only where ' +
      'Razorpay says the linked account is activated. ' +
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

  @Post('account/refresh')
  @HttpCode(200)
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'refreshPayoutAccount',
    summary: 'Ask Razorpay about the linked account, and follow its answer',
    description:
      'A pending account Razorpay has activated becomes active; an active one it no ' +
      'longer has activated drops to pending; a suspended one stays suspended. One ' +
      'person may do this, because it can only make the status what the aggregator ' +
      'says. Route’s account webhook does the same without being asked (S2-PAY-19).',
  })
  @ApiOkResponse({ type: PayoutAccount })
  @ApiUnprocessableEntityResponse({ description: 'No payout account, or Razorpay does not know it.' })
  @ApiServiceUnavailableResponse({ description: 'Razorpay could not be asked. Nothing changed.' })
  refreshAccount(): Promise<PayoutAccount> {
    return this.settlements.refreshAccount();
  }

  /*
   * A school changes its own payout account with two people (S2-PAY-13).
   *
   * Each route needs A on invoicing_payments through a grant that names no
   * scope, from the school's permission rows. The service adds the rule a
   * permission cannot express: the second person is not the first.
   */

  @Get('account/proposal')
  @RequirePermission({ module: 'invoicing_payments', level: 'R', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPayoutAccountProposal',
    summary: 'A change of payout account waiting on a second approver',
    description:
      'Null when nothing is pending. Not in force: every payment keeps settling to the ' +
      'current account until a different member of staff approves it.',
  })
  @ApiOkResponse({ type: PayoutAccountProposal })
  proposal(): Promise<PayoutAccountProposal | null> {
    return this.proposals.pending();
  }

  @Post('account/proposal')
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'proposePayoutAccount',
    summary: 'Propose the linked account a school settles to',
    description:
      'Nothing changes yet. The proposal waits in the approvals queue of everyone else who ' +
      'holds approval on payments, lapses after seven days, and replaces any proposal ' +
      'already pending. The account already in force may be proposed to change its ' +
      'status - making it active takes two people. A platform operator in a support ' +
      'session records the account directly instead.',
  })
  @ApiCreatedResponse({ type: PayoutAccountProposal })
  @ApiConflictResponse({ description: 'That is already the school’s account, with that status.' })
  propose(@Body() body: SetPayoutAccount): Promise<PayoutAccountProposal> {
    return this.proposals.propose(body);
  }

  @Post('account/proposal/:id/approve')
  @HttpCode(200)
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'approvePayoutAccountProposal',
    summary: 'Approve a proposed payout account, which then applies',
    description:
      'Only somebody other than the proposer, and only within seven days. The account ' +
      'changes in the same transaction, and payments opened from then on settle to it.',
  })
  @ApiOkResponse({ type: PayoutAccount })
  @ApiForbiddenResponse({ description: 'The caller proposed it, or may not approve payments.' })
  @ApiNotFoundResponse({ description: 'No such proposal.' })
  @ApiConflictResponse({
    description:
      'Already decided, lapsed, the linked account is another school’s, or the proposal ' +
      'makes it active and Razorpay says it is not activated.',
  })
  @ApiServiceUnavailableResponse({
    description: 'The proposal makes the account active and Razorpay could not be asked. Nothing changed.',
  })
  approve(@Param('id', ParseUUIDPipe) id: string): Promise<PayoutAccount> {
    return this.proposals.approve(id);
  }

  @Post('account/proposal/:id/withdraw')
  @HttpCode(200)
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'withdrawPayoutAccountProposal',
    summary: 'Withdraw a proposed payout account; the current one stays',
  })
  @ApiOkResponse({ type: PayoutAccountProposal })
  @ApiNotFoundResponse({ description: 'No such proposal.' })
  @ApiConflictResponse({ description: 'Already decided or lapsed.' })
  withdraw(@Param('id', ParseUUIDPipe) id: string): Promise<PayoutAccountProposal> {
    return this.proposals.withdraw(id);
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
