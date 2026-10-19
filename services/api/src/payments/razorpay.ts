import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable, Logger, NotImplementedException } from '@nestjs/common';

/**
 * Razorpay, over plain HTTP.
 *
 * No SDK. Three calls are used - create an order, fetch a payment, fetch a
 * settlement - and each is a REST request with basic auth. A vendor
 * package would be a dependency to keep current, a second place for the
 * base URL to live, and something to stub in every test; `fetch` against
 * a base URL that a test can point elsewhere is smaller and is the seam
 * that makes the rest of this module testable without a network.
 *
 * `ADR-0007` chose Razorpay Route and deliberately records no limits,
 * fees or timings. Nothing in this file asserts any either: it sends what
 * it is given and reports what comes back.
 *
 * Credentials come from the environment and are never read at import
 * time. The OpenAPI emitter boots the whole application to read its
 * routes, so a module that threw without keys would make generating the
 * contract require production secrets.
 */
export interface RazorpayOrder {
  id: string;
  amount: number;
  currency: string;
  receipt?: string | undefined;
  status: string;
}

export interface RazorpayPayment {
  id: string;
  order_id: string | null;
  /** In paise, as Razorpay counts. The same unit this schema uses. */
  amount: number;
  currency: string;
  /** 'created' | 'authorized' | 'captured' | 'refunded' | 'failed'. */
  status: string;
  method?: string | undefined;
  error_description?: string | null | undefined;
}

/** A refund as Razorpay records it. Only the fields this codebase reads. */
export interface RazorpayRefund {
  id: string;
  payment_id: string;
  /** In paise. */
  amount: number;
  /** 'pending' | 'processed' | 'failed'. */
  status: string;
}

/**
 * One payout to a school's bank.
 *
 * `amount` is what left Razorpay, `fees` and `tax` are what they kept,
 * and none of the three is derivable from the others - which is the
 * whole reason the settlement table holds all of them.
 */
export interface RazorpaySettlement {
  id: string;
  /** In paise. What reached the bank. */
  amount: number;
  /** 'created' | 'processed' | 'failed'. */
  status: string;
  fees: number;
  tax: number;
  /** Seconds. */
  created_at: number;
  utr?: string | null | undefined;
}

/**
 * One line of the recon report: a payment, a refund or an adjustment,
 * and which payout it was part of.
 *
 * `order_id` is the field this codebase matches on, because a payment
 * row here carries the order id rather than Razorpay's payment id - one
 * order is one row here, and a family may make several attempts against
 * it.
 */
export interface RazorpayReconRow {
  entity_id: string;
  /** 'payment' | 'refund' | 'transfer' | 'adjustment'. */
  type: string;
  settlement_id?: string | null | undefined;
  order_id?: string | null | undefined;
  amount?: number | undefined;
  settled_at?: number | null | undefined;
}

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  baseUrl: string;
}

/** Read per call, so a deployment can be configured without a rebuild. */
export function readConfig(env: NodeJS.ProcessEnv = process.env): RazorpayConfig | null {
  const keyId = env['RAZORPAY_KEY_ID'];
  const keySecret = env['RAZORPAY_KEY_SECRET'];
  const webhookSecret = env['RAZORPAY_WEBHOOK_SECRET'];
  if (!keyId || !keySecret || !webhookSecret) return null;
  return {
    keyId,
    keySecret,
    webhookSecret,
    baseUrl: env['RAZORPAY_BASE_URL'] ?? 'https://api.razorpay.com/v1',
  };
}

/**
 * Whether a webhook really came from Razorpay.
 *
 * The signature is an HMAC-SHA256 of the **exact bytes** of the request
 * body, so this takes a Buffer and never a parsed object. Re-serialising
 * the JSON to verify it is the classic way to get this wrong: a
 * round-tripped body differs in key order, whitespace and unicode
 * escaping, the digest does not match, and every genuine webhook is
 * rejected - or worse, somebody "fixes" it by not checking at all.
 *
 * `timingSafeEqual` rather than `===`, because a byte-by-byte comparison
 * that returns early leaks how much of a guess was right.
 */
export function signatureIsValid(raw: Buffer, signature: string, secret: string): boolean {
  if (!signature) return false;

  const expected = createHmac('sha256', secret).update(raw).digest();

  let given: Buffer;
  try {
    given = Buffer.from(signature, 'hex');
  } catch {
    return false;
  }

  // timingSafeEqual throws on a length mismatch, which is itself the
  // answer - a signature of the wrong length is not a signature.
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}

export class RazorpayNotConfiguredError extends Error {
  constructor() {
    super(
      'Razorpay is not configured. Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and ' +
        'RAZORPAY_WEBHOOK_SECRET. They belong in Secrets Manager, never in the repository.',
    );
    this.name = 'RazorpayNotConfiguredError';
  }
}

@Injectable()
export class Razorpay {
  private readonly logger = new Logger(Razorpay.name);

  /** Null where the deployment has no keys, which is every test and the emitter. */
  config(): RazorpayConfig | null {
    return readConfig();
  }

  private must(): RazorpayConfig {
    const config = this.config();
    if (!config) throw new NotImplementedException(new RazorpayNotConfiguredError().message);
    return config;
  }

  /**
   * Creates an order for an amount the caller has already worked out.
   *
   * `receipt` is our own reference and is what ties the order back to an
   * invoice when somebody is looking at Razorpay's dashboard rather than
   * at this database.
   */
  async createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes?: Record<string, string>;
  }): Promise<RazorpayOrder> {
    const config = this.must();
    return this.call<RazorpayOrder>(config, 'POST', '/orders', {
      amount: input.amountPaise,
      currency: 'INR',
      receipt: input.receipt,
      ...(input.notes ? { notes: input.notes } : {}),
    });
  }

  /**
   * What Razorpay currently believes about a payment.
   *
   * The reconciliation path. A webhook that never arrived - dropped,
   * mis-delivered, sent while this service was restarting - leaves a
   * payment pending here and captured there, and asking is the only way
   * to find out.
   */
  async getPayment(paymentId: string): Promise<RazorpayPayment> {
    const config = this.must();
    return this.call<RazorpayPayment>(config, 'GET', `/payments/${encodeURIComponent(paymentId)}`);
  }

  /**
   * A customer, which a recurring token hangs off.
   *
   * Razorpay ties a mandate to a customer rather than to an order, so
   * one has to exist before a registration can be started. `fail_existing: 0`
   * asks them to return the existing customer rather than erroring when
   * a parent has registered before - a school re-registering a family
   * after a failed mandate is ordinary, and the alternative is us
   * keeping our own map of who already exists there.
   */
  async createCustomer(input: {
    name: string;
    contact: string;
    notes?: Record<string, string>;
  }): Promise<{ id: string }> {
    const config = this.must();
    return this.call<{ id: string }>(config, 'POST', '/customers', {
      name: input.name,
      contact: input.contact,
      fail_existing: 0,
      ...(input.notes ? { notes: input.notes } : {}),
    });
  }

  /**
   * An order that registers a mandate rather than collecting a fee.
   *
   * The amount is the *registration* amount, not the fee - usually a
   * rupee, refunded, or zero where the method allows it. What matters
   * is `token`, which carries the authorisation: the ceiling, how often
   * it may be used and until when. Those are what the payer's bank
   * shows the parent and then enforces.
   */
  async createMandateOrder(input: {
    customerId: string;
    amountPaise: number;
    receipt: string;
    maxAmountPaise: number;
    frequency: string;
    startAt: number;
    expireBy: number;
    notes?: Record<string, string>;
  }): Promise<RazorpayOrder> {
    const config = this.must();
    return this.call<RazorpayOrder>(config, 'POST', '/orders', {
      amount: input.amountPaise,
      currency: 'INR',
      receipt: input.receipt,
      customer_id: input.customerId,
      method: 'upi',
      payment_capture: true,
      token: {
        max_amount: input.maxAmountPaise,
        expire_at: input.expireBy,
        frequency: input.frequency,
        start_at: input.startAt,
      },
      ...(input.notes ? { notes: input.notes } : {}),
    });
  }

  /**
   * Charging an existing authorisation. No parent is present.
   *
   * `recurring: '1'` is what tells Razorpay this is a debit under a
   * mandate rather than a fresh payment, and it is the field that makes
   * the difference between a charge the bank honours and one it
   * declines for want of a customer.
   */
  async chargeToken(input: {
    customerId: string;
    tokenId: string;
    orderId: string;
    amountPaise: number;
    description: string;
  }): Promise<RazorpayPayment> {
    const config = this.must();
    return this.call<RazorpayPayment>(config, 'POST', '/payments/create/recurring', {
      customer_id: input.customerId,
      token: input.tokenId,
      order_id: input.orderId,
      amount: input.amountPaise,
      currency: 'INR',
      recurring: '1',
      description: input.description,
    });
  }

  /**
   * The payouts Razorpay has made in a window.
   *
   * One row per batch, with their fee and the tax on it already
   * deducted - which is why `amount` is never the sum of the payments
   * it covers, and why all of these numbers are recorded rather than
   * one of them being worked out from the others.
   *
   * Seconds, as their API counts, and inclusive at both ends.
   */
  async listSettlements(input: { from: number; to: number; count?: number }): Promise<
    RazorpaySettlement[]
  > {
    const config = this.must();
    const query = new URLSearchParams({
      from: String(input.from),
      to: String(input.to),
      count: String(input.count ?? 100),
    });
    const body = await this.call<{ items?: RazorpaySettlement[] }>(
      config,
      'GET',
      `/settlements?${query.toString()}`,
    );
    return body.items ?? [];
  }

  /**
   * Which payments made up a day's payout.
   *
   * The settlement list says a payout happened; only the recon report
   * says what was in it. Without this a school can see that money
   * arrived and not which fees it was, which is the question they
   * actually have.
   *
   * It is fetched a day at a time because that is how Razorpay publishes
   * it, not by choice.
   */
  async settlementRecon(input: {
    year: number;
    month: number;
    day?: number;
  }): Promise<RazorpayReconRow[]> {
    const config = this.must();
    const query = new URLSearchParams({
      year: String(input.year),
      month: String(input.month),
      ...(input.day === undefined ? {} : { day: String(input.day) }),
      count: '1000',
    });
    const body = await this.call<{ items?: RazorpayReconRow[] }>(
      config,
      'GET',
      `/settlements/recon/combined?${query.toString()}`,
    );
    return body.items ?? [];
  }

  /**
   * Returning a captured payment, in full.
   *
   * Against Razorpay's payment id - the `pay_` one a capture carries - not
   * the order, because a refund is of money that arrived and an order is only
   * the request for it. Full, never partial: the one caller is a course
   * refund, which takes the whole entitlement back and so returns the whole
   * amount. One settlement leg (ADR-0009) means there are no transfers to
   * reverse alongside it; the money comes back out of the school's balance,
   * which is the only place it ever went.
   */
  async refundPayment(input: {
    paymentId: string;
    amountPaise: number;
    notes?: Record<string, string>;
  }): Promise<RazorpayRefund> {
    const config = this.must();
    return this.call<RazorpayRefund>(
      config,
      'POST',
      `/payments/${encodeURIComponent(input.paymentId)}/refund`,
      {
        amount: input.amountPaise,
        ...(input.notes ? { notes: input.notes } : {}),
      },
    );
  }

  /** The payments Razorpay has against one order, newest first in its own order. */
  async paymentsForOrder(orderId: string): Promise<RazorpayPayment[]> {
    const config = this.must();
    const body = await this.call<{ items?: RazorpayPayment[] }>(
      config,
      'GET',
      `/orders/${encodeURIComponent(orderId)}/payments`,
    );
    return body.items ?? [];
  }

  private async call<T>(
    config: RazorpayConfig,
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');

    const response = await fetch(`${config.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Basic ${auth}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const text = await response.text();
    if (!response.ok) {
      /*
       * The status and Razorpay's own description, and nothing else.
       *
       * Their error bodies quote back what was sent, which for an order
       * is amounts and notes rather than credentials - but a log line is
       * read by more people than a database row, so this keeps it to the
       * two fields that say what to do about it.
       */
      const described = describe(text);
      this.logger.error(`Razorpay ${method} ${path} -> ${response.status}: ${described}`);
      throw new RazorpayError(response.status, described);
    }

    return JSON.parse(text) as T;
  }
}

export class RazorpayError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
  ) {
    super(`Razorpay returned ${status}: ${detail}`);
    this.name = 'RazorpayError';
  }
}

/** Razorpay's `{ error: { description } }`, or the status on its own. */
function describe(text: string): string {
  try {
    const body = JSON.parse(text) as { error?: { description?: string; code?: string } };
    return body.error?.description ?? body.error?.code ?? 'no description';
  } catch {
    return 'unreadable body';
  }
}
