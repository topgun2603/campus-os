import {
  Controller,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ApiBearerAuth,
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
import { PaymentOrder } from './payments.dto';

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
 * of it. The amount is the invoice's outstanding balance, and the caller
 * cannot name another.
 *
 * Under `finance/invoices` beside the child's bill list (S2-API-21) that
 * the pay button sits on, rather than under `payments`, so the family's
 * routes read as one place.
 */
@ApiTags('payments')
@Controller({ path: 'finance/invoices', version: '1' })
export class InvoicePaymentsController {
  constructor(private readonly payments: PaymentsService) {}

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
      'Opens a payment for the whole outstanding amount of one invoice of a child the ' +
      'caller reaches - a guardian their own children - and returns what a checkout ' +
      'needs. The same path as the office’s payment: a pending row here first, then the ' +
      'order at the aggregator, carrying one transfer of the whole amount to the ' +
      'school’s own linked account. The amount is the invoice’s, never the caller’s. ' +
      'Pressing twice within the minute returns the order already open rather than a ' +
      'second one. Nothing is credited until the aggregator’s signed webhook confirms ' +
      'the capture. Needs W on fee_payments, which the parent preset holds.',
  })
  @ApiCreatedResponse({ type: PaymentOrder })
  @ApiAggregatorResponses('order')
  @ApiForbiddenResponse({
    description:
      'The caller may not pay fees, or the bill is not a child of theirs - the same ' +
      'answer for another family’s bill, another school’s and an id that names no bill.',
  })
  @ApiConflictResponse({
    description:
      'The bill is already paid in full, or a payment for it was made a moment ago.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'Voided, not yet issued, or the school cannot collect payment yet (no active ' +
      'linked account with the aggregator).',
  })
  pay(
    @Param('invoiceId', ParseUUIDPipe) invoiceId: string,
    @Req() request: Request,
  ): Promise<PaymentOrder> {
    // Called for its 401: a payment must not be opened without a tenant
    // context. The audit actor comes from that context, not from here.
    signedIn(request);
    return this.payments.start({ invoiceId });
  }
}

function signedIn(request: Request): void {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  if (!claims || !currentContext()) throw new UnauthorizedException('Sign-in required.');
}
