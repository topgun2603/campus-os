import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ApiAggregatorResponses } from './aggregator-responses';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { RequirePermission } from '../authz/permission.decorator';
import { MandatesService } from './mandates.service';
import {
  ChargeQuery,
  ChargeResult,
  Debit,
  DebitQuery,
  Mandate,
  MandateRegistration,
  NoticeResult,
  RegisterMandate,
  RevokeMandate,
  ScheduleDebit,
} from './mandates.dto';

/**
 * UPI AutoPay.
 *
 * Three endpoints do the collecting and they are deliberately three:
 * schedule, notify, charge. A single "collect the fees" call would send
 * the notice in the same second as the debit, which is not a notice
 * period - and the mistake would be invisible until somebody asked.
 *
 * Charging is `A` rather than `W`. Taking money from a family's bank
 * account with nobody present is the most consequential thing this API
 * does, and it should sit with whoever holds approval on money rather
 * than with everyone who can raise an invoice.
 *
 * A mandate is a family's bank authorisation for one child, so it is
 * reached as the child is: registering one, or listing one child's, declares
 * that student and the guard answers one 403 for a child out of reach, a
 * child at another school and an id that names nobody. The list without a
 * child named holds the reachable children's mandates only.
 *
 * Revoking one, scheduling a debit under one, and reading a debit name a
 * mandate or a debit rather than a child; the guard walks each back to the
 * mandate's student and asks the same question, with the same 403. The
 * debits list is narrowed to the reachable children's, as the mandates list
 * is. The notice and charge passes name nobody and stay school-wide, so they
 * need their level through a grant that names no scope (S2-PAY-10): a grant
 * narrowed to some children cannot send every family's notice.
 */
@ApiTags('payments')
@Controller({ path: 'mandates', version: '1' })
export class MandatesController {
  constructor(private readonly mandates: MandatesService) {}

  @Post()
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'W',
    row: { kind: 'student', from: 'body', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'registerMandate',
    summary: 'Start a UPI AutoPay authorisation',
    description:
      'Creates a pending mandate and an order the parent’s app approves. A rupee is ' +
      'charged to prove the account works and refunded; the authorisation is the ' +
      'point. It becomes usable when the token arrives by webhook, not before - so ' +
      'there is no window in which a collection run can pick up a half-finished ' +
      'registration.',
  })
  @ApiCreatedResponse({ type: MandateRegistration })
  @ApiAggregatorResponses('registration')
  @ApiForbiddenResponse({
    description:
      'No write access to payments, or the student is not one the caller reaches - ' +
      'including a student who does not exist. Nothing is created and nobody is charged.',
  })
  register(@Body() body: RegisterMandate): Promise<MandateRegistration> {
    return this.mandates.register(body);
  }

  @Get()
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'student', from: 'query', key: 'studentId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listMandates',
    summary: 'The standing authorisations this school holds',
    description:
      '`usable` is active, in date and holding a token - all three, because any one ' +
      'missing is a collection run that fails at the last step. Only the mandates of ' +
      'students the caller reaches are listed; naming a student outside that reach is ' +
      'refused.',
  })
  @ApiOkResponse({ type: [Mandate] })
  @ApiForbiddenResponse({
    description:
      'No read access to payments, or the named student is not one the caller reaches - ' +
      'the same answer for another section, another school and an id that names nobody.',
  })
  list(
    @Req() request: Request,
    @Query('studentId') studentId?: string,
  ): Promise<Mandate[]> {
    const { tenantId, userId } = who(request);
    return this.mandates.list(tenantId, userId, studentId);
  }

  @Post(':id/revoke')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'W',
    row: { kind: 'mandate', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'revokeMandate',
    summary: 'End an authorisation, and cancel what was queued under it',
    description:
      'Scheduled and notified debits are cancelled with it. A revoked authorisation ' +
      'with debits still queued is the arrangement that takes money a family has ' +
      'withdrawn permission for.',
  })
  @ApiCreatedResponse({ type: Mandate })
  @ApiConflictResponse({ description: 'Already revoked.' })
  @ApiForbiddenResponse({
    description:
      'No write access to payments, or the mandate’s student is not one the caller ' +
      'reaches - the same answer for another section, another school and an id that ' +
      'names nothing. Nothing is revoked or cancelled.',
  })
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RevokeMandate,
  ): Promise<Mandate> {
    return this.mandates.revoke(id, body.reason);
  }

  @Post('debits')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'W',
    // The mandate, and the bill when one is named: both must be within reach,
    // and the service checks the bill is the mandate's own child's (S2-PAY-11).
    row: [
      { kind: 'mandate', from: 'body', key: 'mandateId' },
      { kind: 'invoice', from: 'body', key: 'invoiceId' },
    ],
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'scheduleDebit',
    summary: 'Intend to collect, on a date',
    description:
      'Collects nothing. The amount is checked against the mandate’s cap here as well ' +
      'as by the bank later, because finding out at the bank means the notice has ' +
      'already gone to the parent for money that was never going to be taken. A ' +
      'repeated idempotencyKey returns the debit already scheduled.',
  })
  @ApiCreatedResponse({ type: Debit })
  @ApiUnprocessableEntityResponse({
    description:
      'Not active, past the cap, after the mandate lapses, or the bill named is not the ' +
      'mandate’s own child’s.',
  })
  @ApiForbiddenResponse({
    description:
      'No write access to payments, or the mandate’s student is not one the caller ' +
      'reaches - including a mandate that does not exist. Nothing is scheduled.',
  })
  schedule(@Body() body: ScheduleDebit): Promise<Debit> {
    return this.mandates.schedule(body);
  }

  @Post('debits/notify')
  @RequirePermission({ module: 'invoicing_payments', level: 'W', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'notifyDebits',
    summary: 'Send the pre-debit notice for everything due',
    description:
      'A debit only advances if the message actually went. A failed notice leaves it ' +
      'scheduled, so the charge pass will not pick it up - a parent who was not told ' +
      'is a debit not taken, which is the safe direction.',
  })
  @ApiCreatedResponse({ type: NoticeResult })
  notify(@Query('dueBy') dueBy?: string): Promise<NoticeResult> {
    // Default: everything due within a week, which is the window a
    // notice has to be sent in to be ahead of the debit at all.
    const by = dueBy ?? new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    return this.mandates.notifyDue(by);
  }

  @Post('debits/charge')
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'chargeDebits',
    summary: 'Take the debits whose notice has been out long enough',
    description:
      'Approve rather than write: taking money from a family’s account with nobody ' +
      'present is the most consequential thing this API does. `noticeHours` has a ' +
      'floor of twenty-four and is clamped to it, so a deployment can be stricter and ' +
      'never quicker. A mandate revoked between the notice and the charge fails the ' +
      'debit rather than taking the money, and so does a debit for more than its bill ' +
      'still owes - paid meanwhile by hand, or held by an open checkout.',
  })
  @ApiCreatedResponse({ type: ChargeResult })
  charge(@Query() query: ChargeQuery): Promise<ChargeResult> {
    return this.mandates.chargeNotified(query.noticeHours ?? 24);
  }

  @Get('debits')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'mandate', from: 'query', key: 'mandateId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'listDebits',
    summary: 'What is scheduled, notified, taken or failed',
    description:
      'Only debits under the mandates of students the caller reaches are listed; naming ' +
      'a mandate outside that reach is refused.',
  })
  @ApiOkResponse({ type: [Debit] })
  @ApiForbiddenResponse({
    description:
      'No read access to payments, or the named mandate’s student is not one the caller ' +
      'reaches - the same answer for another section, another school and an id that ' +
      'names nothing.',
  })
  debits(@Req() request: Request, @Query() query: DebitQuery): Promise<Debit[]> {
    const { tenantId, userId } = who(request);
    return this.mandates.debits(tenantId, userId, query);
  }

  @Get('debits/:id')
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'debit', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({ operationId: 'getDebit', summary: 'One intended or taken debit' })
  @ApiOkResponse({ type: Debit })
  @ApiForbiddenResponse({
    description:
      'No read access to payments, or the debit’s student is not one the caller reaches - ' +
      'the same answer for another section, another school and an id that names nothing.',
  })
  debit(@Param('id', ParseUUIDPipe) id: string): Promise<Debit> {
    return this.mandates.debit(id);
  }
}

function who(request: Request): { tenantId: string; userId: string } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub };
}
