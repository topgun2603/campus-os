import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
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
  ApiExcludeEndpoint,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ApiAggregatorResponses } from './aggregator-responses';
import type { Request } from 'express';
import { currentContext } from '../database/tenant-context';
import { RequirePermission } from '../authz/permission.decorator';
import { Public } from '../auth/public.decorator';
import type { AccessTokenClaims } from '../auth/tokens.service';
import { CreatorKycService } from './creator-kyc.service';
import type { RouteAccountEvent } from './creator-kyc.service';
import { PaymentsService } from './payments.service';
import type { WebhookEvent } from './payments.service';
import { Razorpay, signatureIsValid } from './razorpay';
import { SettlementsService } from './settlements.service';
import {
  PaymentOrder,
  PaymentRecord,
  ReconcileQuery,
  ReconcileResult,
  StartPayment,
} from './payments.dto';

/**
 * Collecting a fee.
 *
 * Gated on `invoicing_payments`: opening a payment is W, because it puts
 * an order in front of a family, and reading one is R - of a payment the
 * caller reaches. Reconciling is a pass over every family's payments, so it
 * needs its level through a grant with no scope (S2-PAY-10).
 */
@ApiTags('payments')
@Controller({ path: 'payments', version: '1' })
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('orders')
  /*
   * The bill is a row the guard asks about (S2-PAY-11): a bursar whose grant
   * is one campus opens orders on that campus's bills, and not another's.
   * The same walk the family's pay route makes, from the invoice to its
   * child, and the same answer for a bill out of reach and one that is not.
   */
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'W',
    row: { kind: 'invoice', from: 'body', key: 'invoiceId' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'startPayment',
    summary: 'Open a payment against an invoice',
    description:
      'Writes a pending payment here, then creates the order at the aggregator - that ' +
      'way round, because the reverse loses a payment entirely if this process dies ' +
      'between the two and the family has already been charged. The amount defaults ' +
      'to what is outstanding and is computed from the invoice rather than taken from ' +
      'the caller. The aggregator is asked with no database transaction open, and within ' +
      'a deadline: an attempt it does not answer is closed as failed and answered 503, ' +
      'and trying again is safe. The same payment opened twice within the minute returns the order ' +
      'already open rather than a second one. A bill is paid once: an order still open ' +
      'on it (younger than thirty minutes) counts against what it owes, so a second ' +
      'checkout may ask only for what is left. A guardian pays through ' +
      '`payInvoice` instead; this route is the office’s, for a bill the caller reaches.',
  })
  @ApiCreatedResponse({ type: PaymentOrder })
  @ApiAggregatorResponses('order')
  @ApiConflictResponse({
    description:
      'That invoice is already paid in full, a payment for this amount was made ' +
      'against it a moment ago, or the rest of it is already in an open checkout.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Voided, not yet issued, or more than is owed less what open checkouts hold.',
  })
  @ApiForbiddenResponse({
    description:
      'No write access to payments, or the bill is not one the caller reaches - the same ' +
      'answer for another campus’s bill, another school’s and an id that names none.',
  })
  start(@Body() body: StartPayment, @Req() request: Request): Promise<PaymentOrder> {
    // Called for its 401: a payment must not be opened without a tenant
    // context, and the audit label comes from that context rather than
    // from here.
    who(request);
    return this.payments.start(body);
  }

  @Get(':id')
  /*
   * The payment is a row the guard asks about (S2-PAY-10). R on
   * invoicing_payments alone used to read any payment in the school by id,
   * and the parent preset holds R - for its own children. A payment is
   * reached as the child its bill or mandate is about, by the person whose
   * checkout opened a course order, or by the office at its campus.
   */
  @RequirePermission({
    module: 'invoicing_payments',
    level: 'R',
    row: { kind: 'payment', from: 'params', key: 'id' },
  })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'getPayment',
    summary: 'One payment',
    description:
      'A guardian reads the payments against their own children’s bills and mandates - ' +
      'the status a checkout polls - the person who bought a course the payment for it, ' +
      'and the office the payments at its campus.',
  })
  @ApiOkResponse({ type: PaymentRecord })
  @ApiForbiddenResponse({
    description:
      'No read access to payments, or the payment is not one the caller reaches - the same ' +
      'answer for another family’s payment, another school’s and an id that names none.',
  })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<PaymentRecord> {
    return this.payments.get(id);
  }

  @Post('reconcile')
  @RequirePermission({ module: 'invoicing_payments', level: 'A', unscoped: true })
  @ApiBearerAuth('tenant-jwt')
  @ApiOperation({
    operationId: 'reconcilePayments',
    summary: 'Ask the aggregator about everything stuck pending',
    description:
      'Webhooks are dropped, mis-delivered, or arrive while this service is ' +
      'restarting, and a payment pending here and captured there is money a school ' +
      'has and does not know about. This only ever moves a payment forward - where ' +
      'the two disagree about an amount it moves nothing and reports the id, because ' +
      'resolving that by overwriting one number with the other is how a ledger stops ' +
      'being evidence.',
  })
  @ApiOkResponse({ type: ReconcileResult })
  reconcile(@Query() query: ReconcileQuery, @Req() request: Request): Promise<ReconcileResult> {
    const { tenantId } = who(request);
    return this.payments.reconcile(tenantId, query.olderThanMinutes ?? 30);
  }
}

/**
 * The one door Razorpay knocks on.
 *
 * Its own controller for the same reason the public admissions intake
 * has one: an unauthenticated route sitting among authenticated ones
 * eventually gets a `@RequirePermission` by copy-paste, or worse, one of
 * its neighbours loses theirs and nobody notices.
 *
 * Razorpay is the authority on whether money arrived. The browser is
 * not: a parent's phone dying on the confirmation screen must not lose a
 * payment, and a page that says "paid" must never be believed on its
 * own.
 */
@ApiTags('payments')
@Controller({ path: 'public/payments', version: '1' })
export class PaymentWebhookController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly razorpay: Razorpay,
    private readonly creatorKyc: CreatorKycService,
    private readonly settlements: SettlementsService,
  ) {}

  @Post('razorpay/webhook')
  @Public()
  // 200 for anything we have decided about, including "not ours". Razorpay
  // retries on a non-2xx for days, and retrying will not make an unknown
  // order known.
  @HttpCode(200)
  @Header('cache-control', 'no-store')
  // Not in the contract: it is Razorpay's to call, the shape is theirs, and
  // publishing it in a client SDK would invite somebody to call it.
  @ApiExcludeEndpoint()
  async receive(@Req() request: Request): Promise<{ status: string }> {
    const config = this.razorpay.config();
    if (!config) {
      // Unconfigured is not "accept anything". Without a secret there is
      // no way to tell Razorpay from anybody else.
      throw new UnauthorizedException('Not accepting webhooks.');
    }

    /*
     * The exact bytes, never the parsed object.
     *
     * The signature is an HMAC over the body as sent. Re-serialising the
     * parsed JSON to check it produces different bytes - key order,
     * whitespace, unicode escaping - so every genuine webhook would be
     * rejected, and the usual "fix" for that is to stop checking. This
     * is why the application is created with `rawBody`.
     */
    const raw = (request as Request & { rawBody?: Buffer }).rawBody;
    if (!raw) {
      throw new BadRequestException('The request body was not readable.');
    }

    const signature = String(request.headers['x-razorpay-signature'] ?? '');
    if (!signatureIsValid(raw, signature, config.webhookSecret)) {
      // Deliberately says nothing about which part was wrong.
      throw new UnauthorizedException('Bad signature.');
    }

    let event: WebhookEvent;
    try {
      event = JSON.parse(raw.toString('utf8')) as WebhookEvent;
    } catch {
      throw new BadRequestException('The request body was not JSON.');
    }

    // A linked account: Route's onboarding events, not a payment's. A school's
    // payout account first (S2-PAY-19), then a creator's (S4-PAY-01).
    if (/^(account|product\.route)\./.test(String(event.event))) {
      const school = await this.settlements.applyAccountWebhook(event as unknown as RouteAccountEvent);
      if (school) return { status: school };
      return { status: await this.creatorKyc.applyWebhook(event as unknown as RouteAccountEvent) };
    }

    const outcome = await this.payments.applyWebhook(event);
    return { status: outcome };
  }
}

/** The signed-in person, or a 401 rather than a query with no tenant in it. */
function who(request: Request): { tenantId: string; userId: string; name: string | undefined } {
  const claims = (request as Request & { claims?: AccessTokenClaims }).claims;
  const context = currentContext();
  if (!claims || !context) throw new UnauthorizedException('Sign-in required.');
  return { tenantId: context.tenantId, userId: claims.sub, name: context.actorLabel };
}
