import {
  Body,
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ApiAggregatorResponses } from './aggregator-responses';
import type { Request } from 'express';
import { RequirePermission } from '../authz/permission.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { currentContext } from '../database/tenant-context';
import { PaymentsService } from './payments.service';
import { PayInvoice, PaymentOrder } from './payments.dto';
import { CounterPaymentsService } from './counter-payments.service';
import { CounterPayment, RecordCounterPayment } from './counter-payments.dto';

/**
 * A family paying its own child's bill (S2-PAY-08).
 *
 * Its own route rather than a second permission on the office's. The
 * office's `POST /v1/payments/orders` needs W on invoicing_payments - the
 * cell that also takes AutoPay mandates and sends pre-debit notices - and
 * names any bill in the school for any amount. A guardian needs none of
 * that: one bill, of a child of theirs, for what is owed on it. So this is
 * W on fee_payments, a cell the parent preset holds and no other preset
 * does, and the invoice in the path is a row the guard walks back to its
 * child and asks about as the child is - their own, and nobody else's. A
 * refusal is the guard's, before the invoice is read and before the
 * aggregator is asked for anything, so nothing is written for it.
 *
 * What happens after the guard is the office's path exactly: the same
 * service, so every rule S2-PAY-05 made - only a school with an active
 * linked account collects, and every order carries one transfer of its
 * whole amount to it - holds here because it is the same code, not a copy
 * of it.
 *
 * The amount is the family's to choose (S2-PAY-12, owner answer D32): any
 * whole number of paise from one rupee up to what is left on the bill, the
 * whole of it when they name none. "What is left" is the bill's outstanding
 * balance less any checkout still open on it, read with the bill locked
 * (owed.ts), so two part payments started at once on two phones take turns
 * and the second is refused anything beyond the remainder - a bill is never
 * collected twice over. Zero, over-paying, a paid bill and a voided one are
 * all refused before the aggregator is asked.
 *
 * The platform absorbs the aggregator's charges (owner answer B1): the
 * order's one transfer is the whole amount the family paid, so the school's
 * linked account receives every rupee and the fee is taken from the
 * platform's own balance, never from the school's leg or added to the
 * family's.
 *
 * Under `finance/invoices` beside the child's bill list (S2-API-21) that
 * the pay button sits on, rather than under `payments`, so the family's
 * routes read as one place.
 */
@ApiTags('payments')
@Controller({ path: 'finance/invoices', version: '1' })
export class InvoicePaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly counter: CounterPaymentsService,
  ) {}

  @Post(':invoiceId/payments')
  @RequirePermission({
    module: 'fee_payments',
    level: 'W',
    row: { kind: 'invoice', from: 'params', key: 'invoiceId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'payInvoice',
    summary: 'Pay what is owed on one of your child’s bills',
    description:
      'Opens a payment for part or all of one invoice of a child the caller reaches - a ' +
      'guardian their own children - and returns what a checkout (a UPI app, through ' +
      'the aggregator’s intent flow) needs. Any amount from ₹1 up to what is left: the ' +
      'outstanding balance less any checkout still open on the bill; omitted pays all ' +
      'of it. The same path as the office’s payment: a pending row here first, then the ' +
      'order at the aggregator, carrying one transfer of the whole amount to the ' +
      'school’s own linked account - the platform absorbs the aggregator’s charges. ' +
      'Pressing twice within the minute for the same amount returns the order already ' +
      'open rather than a second one. Nothing is credited until the aggregator’s signed ' +
      'webhook confirms the capture. Needs W on fee_payments, which the parent preset holds.',
  })
  @ApiBody({ type: PayInvoice, required: false })
  @ApiCreatedResponse({ type: PaymentOrder })
  @ApiBadRequestResponse({ description: 'An amount below ₹1 (100 paise), or not a whole number.' })
  @ApiAggregatorResponses('order')
  @ApiForbiddenResponse({
    description:
      'The caller may not pay fees, or the bill is not a child of theirs - the same ' +
      'answer for another family’s bill, another school’s and an id that names no bill.',
  })
  @ApiConflictResponse({
    description:
      'The bill is already paid in full, a payment for the rest of it is still in ' +
        'progress, or a payment for it was made a moment ago.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'More than is left to pay, voided, not yet issued, or the school cannot collect ' +
      'payment yet (no active linked account with the aggregator).',
  })
  pay(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() body: PayInvoice,
    @Req() request: Request,
  ): Promise<PaymentOrder> {
    // Called for its 401: a payment must not be opened without a tenant
    // context. The audit actor comes from that context, not from here.
    signedIn(request);
    return this.payments.start({ invoiceId, amountPaise: body?.amountPaise });
  }

  @Post(':invoiceId/counter-payments')
  /*
   * The office's pen (S3-API-60): W on invoicing_payments, which the parent
   * preset does not hold, and the bill is a row the guard asks about, so a
   * clerk whose grant is one campus records nothing on another's.
   */
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'W',
    row: { kind: 'invoice', from: 'params', key: 'invoiceId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'recordCounterPayment',
    summary: 'Record cash, a cheque or a bank transfer taken at the school counter',
    description:
      'Records money handed to the office against one bill and gives it the next receipt ' +
      'number from the campus’s series, in one transaction with its audit event. Cash, a ' +
      'cheque (its number and bank) or a bank transfer straight to the school’s account (its ' +
      'UTR). The money never passed through the aggregator, so it is recorded as already the ' +
      'school’s. Up to what is left on the bill: more is refused, never trimmed. The same ' +
      'idempotency key again answers with the payment already recorded. A cheque that ' +
      'bounces is marked so separately, which takes the credit back. Needs W on invoicing_payments.',
  })
  @ApiBody({ type: RecordCounterPayment })
  @ApiCreatedResponse({ type: CounterPayment })
  @ApiBadRequestResponse({ description: 'A missing or malformed amount, method, cheque number, bank, UTR or key.' })
  @ApiForbiddenResponse({
    description:
      'The caller may not take fees, or the bill is out of their reach - the same answer for ' +
      'another campus’s bill, another school’s, and an id that names no bill.',
  })
  @ApiConflictResponse({
    description: 'The bill is already paid in full, or the key already recorded a different payment.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'More than is left to pay, voided, not yet issued, or a day in the future or over a year ago.',
  })
  recordCounter(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Body() body: RecordCounterPayment,
    @Req() request: Request,
  ): Promise<CounterPayment> {
    signedIn(request);
    return this.counter.record(invoiceId, body);
  }
}

function signedIn(request: Request): void {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  if (!claims || !currentContext()) throw new UnauthorizedException('Sign-in required.');
}
