import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  BadGatewayException,
  Injectable,
  Logger,
  NotImplementedException,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * Razorpay, over plain HTTP.
 *
 * No SDK. A handful of calls are used - orders (each carrying one Route
 * transfer to the school), payments, refunds and transfers - and each is a
 * REST request with basic auth. A vendor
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
  /** In paise, so far. */
  amount_refunded?: number | undefined;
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
 * One payout from a school's linked account to the school's bank, as a
 * transfer's `recipient_settlement` carries it.
 *
 * `amount` is what left Razorpay, `fees` and `tax` are what they kept,
 * and none of the three is derivable from the others - which is the
 * whole reason the settlement table holds all of them. Optional, because
 * whether a linked account's settlement carries fees at all is Razorpay's
 * to say (ADR-0007 records no fees on purpose); absent is recorded as 0.
 */
export interface RazorpaySettlement {
  id: string;
  /** In paise. What reached the bank. */
  amount: number;
  /** 'created' | 'processed' | 'failed'. */
  status: string;
  fees?: number | undefined;
  tax?: number | undefined;
  /** Seconds. */
  created_at: number;
  utr?: string | null | undefined;
}

/**
 * One Route transfer: money moved from a captured payment to a linked
 * account. Only the fields this codebase reads.
 *
 * A transfer named on an order is created by Razorpay when the payment
 * is captured, so this is how we learn its id and, later, which of the
 * linked account's settlements it went out in.
 */
export interface RazorpayTransfer {
  id: string;
  /**
   * What the transfer was made from. For a transfer named on an order
   * this may be the order id or the captured payment id - their
   * documentation shows both shapes in different places, so matching
   * accepts either and nothing else.
   */
  source: string;
  /** The linked account it went to. */
  recipient: string;
  /** In paise. */
  amount: number;
  currency?: string | undefined;
  amount_reversed?: number | undefined;
  /**
   * 'created' | 'pending' | 'processed' | 'failed' | 'reversed' |
   * 'partially_reversed', as Route reports it. Not on every shape this
   * codebase has been sent, so absent is "not said" rather than anything.
   */
  status?: string | undefined;
  /** Why a failed transfer failed, where Route says. */
  error?: { description?: string | null; reason?: string | null } | null | undefined;
  on_hold?: boolean | undefined;
  /** Null until the linked account's settlement has happened. */
  recipient_settlement_id?: string | null | undefined;
  /** Present when asked for with `expand[]=recipient_settlement`. */
  recipient_settlement?: RazorpaySettlement | null | undefined;
  /** Seconds. */
  created_at?: number | undefined;
}

/**
 * The one destination every order names: the school's linked account.
 *
 * Only the account. The amount is never a caller's to choose - it is the
 * whole order, because ADR-0009 settles every rupee to the school in one
 * leg, and a caller that could pass a smaller transfer could leave the
 * difference resting with the platform.
 */
export interface SchoolDestination {
  /** The Route linked account id (`acc_...`) from the school's payout account. */
  linkedAccount: string;
}

/**
 * The `transfers` array for an order: one leg, the whole amount, to the
 * school, released on the aggregator's ordinary settlement cycle.
 *
 * `on_hold: false` is sent rather than left to a default, because it is a
 * decision (ADR-0009, addendum of 2026-10-22): holding a school's fees at
 * the aggregator would make the platform the party that decides when a
 * school is paid, which is the float ADR-0007 rejects in another shape.
 */
export function schoolTransfers(
  destination: SchoolDestination,
  amountPaise: number,
  notes?: Record<string, string>,
): RouteTransfer[] {
  const account = destination.linkedAccount.trim();
  if (!account) {
    // Unreachable through the services, which refuse first. Here so that
    // nothing can build an order that pays nobody.
    throw new Error('An order must name the school’s linked account.');
  }
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 1) {
    throw new RangeError(`A transfer needs a whole, positive amount, not ${amountPaise}`);
  }
  return [
    {
      account,
      amount: amountPaise,
      currency: 'INR',
      on_hold: false,
      ...(notes ? { notes } : {}),
    },
  ];
}

/**
 * The second leg of a network sale: the platform's commission and its GST, to
 * the platform's own linked account (S2-PAY-14, ADR-0015). Taken from the
 * order, which snapshotted the terms; never a caller's to choose.
 */
export interface PlatformLeg {
  linkedAccount: string;
  amountPaise: number;
}

/**
 * The `transfers` for an order that may carry the platform's commission.
 *
 * With no leg, or a leg of nothing, it is `schoolTransfers` - ADR-0009's one
 * leg. With one, it is two: the seller's leg of the rest, and the platform's.
 * They sum to the order amount exactly, and that is checked here before
 * anything is sent: a pair that summed to less would leave the difference in
 * the platform's parent balance with nothing saying whose it is.
 */
export function orderTransfers(
  destination: SchoolDestination,
  amountPaise: number,
  notes?: Record<string, string>,
  platformLeg?: PlatformLeg | null,
): RouteTransfer[] {
  if (!platformLeg || platformLeg.amountPaise === 0) {
    return schoolTransfers(destination, amountPaise, notes);
  }
  const platformAccount = platformLeg.linkedAccount.trim();
  if (!platformAccount) throw new Error('A platform leg must name the platform’s linked account.');
  if (platformAccount === destination.linkedAccount.trim()) {
    throw new Error('The platform leg and the seller’s leg cannot go to one account.');
  }
  if (!Number.isSafeInteger(platformLeg.amountPaise) || platformLeg.amountPaise < 1) {
    throw new RangeError(`A platform leg needs a whole, positive amount, not ${platformLeg.amountPaise}`);
  }
  if (platformLeg.amountPaise >= amountPaise) {
    throw new RangeError('The platform leg cannot be the whole order.');
  }
  const transfers: RouteTransfer[] = [
    ...schoolTransfers(destination, amountPaise - platformLeg.amountPaise, notes),
    {
      account: platformAccount,
      amount: platformLeg.amountPaise,
      currency: 'INR',
      on_hold: false,
      ...(notes ? { notes } : {}),
    },
  ];
  if (transfers.reduce((sum, t) => sum + t.amount, 0) !== amountPaise) {
    throw new Error('The legs of an order must sum to the order.');
  }
  return transfers;
}

/** One element of an order's `transfers`, as Route's order API takes it. */
export interface RouteTransfer {
  account: string;
  amount: number;
  currency: 'INR';
  on_hold: boolean;
  notes?: Record<string, string>;
}

export interface RazorpayConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  baseUrl: string;
  /** The deadline for one call, in milliseconds. Always set: there is no unbounded call. */
  timeoutMs: number;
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
    timeoutMs: timeoutFrom(env['RAZORPAY_TIMEOUT_MS']),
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
   * Creates an order for an amount the caller has already worked out,
   * paying the school it names.
   *
   * `receipt` is our own reference and is what ties the order back to an
   * invoice when somebody is looking at Razorpay's dashboard rather than
   * at this database.
   *
   * `destination` is required, and it is the point of S2-PAY-05: an order
   * without a transfer settles into the platform's own account, which is
   * the one place the handoff says school money must never rest. There is
   * no overload without it.
   */
  async createOrder(input: {
    amountPaise: number;
    receipt: string;
    destination: SchoolDestination;
    /** A network sale's commission (ADR-0015). Absent for everything else. */
    platformLeg?: PlatformLeg | null;
    notes?: Record<string, string>;
  }): Promise<RazorpayOrder> {
    const transfers = orderTransfers(
      input.destination,
      input.amountPaise,
      transferNotes(input),
      input.platformLeg,
    );
    const config = this.must();
    return this.call<RazorpayOrder>(config, 'POST', '/orders', {
      amount: input.amountPaise,
      currency: 'INR',
      receipt: input.receipt,
      transfers,
      ...(input.notes ? { notes: input.notes } : {}),
    });
  }

  /**
   * An order for a marketplace checkout (ADR-0022): the caller names every leg,
   * and they must add up to the whole, so nothing can rest with the platform.
   * Each vendor's leg is on hold until that vendor ships.
   */
  async createMarketOrder(input: { amountPaise: number; receipt: string; transfers: RouteTransfer[]; notes?: Record<string, string> }): Promise<RazorpayOrder> {
    const config = this.must();
    if (input.transfers.reduce((sum, t) => sum + t.amount, 0) !== input.amountPaise) {
      throw new Error('A marketplace order\u2019s legs do not add up to its amount.');
    }
    return this.call<RazorpayOrder>(config, 'POST', '/orders', {
      amount: input.amountPaise,
      currency: 'INR',
      receipt: input.receipt,
      transfers: input.transfers,
      ...(input.notes ? { notes: input.notes } : {}),
    });
  }

  /**
   * An order for the platform's own money: what a seller owes it (S4-MKT-09). No
   * transfers, because all of it stays with the platform. Never a school's or a
   * seller's money, which always names its transfers; this has no caller for those.
   */
  async createPlatformOrder(input: { amountPaise: number; receipt: string; notes?: Record<string, string> }): Promise<RazorpayOrder> {
    const config = this.must();
    return this.call<RazorpayOrder>(config, 'POST', '/orders', { amount: input.amountPaise, currency: 'INR', receipt: input.receipt, ...(input.notes ? { notes: input.notes } : {}) });
  }

  /** The Route transfers an order made, once it is paid. */
  async orderTransfers(orderId: string): Promise<(RazorpayTransfer & { notes?: Record<string, string> })[]> {
    const config = this.must();
    const page = await this.call<{ items?: (RazorpayTransfer & { notes?: Record<string, string> })[] }>(config, 'GET', `/orders/${encodeURIComponent(orderId)}/transfers`);
    return page.items ?? [];
  }

  /** Lifts the hold on a transfer: the vendor has shipped (ADR-0022). */
  async releaseTransferHold(transferId: string): Promise<void> {
    const config = this.must();
    await this.call(config, 'PATCH', `/transfers/${encodeURIComponent(transferId)}`, { on_hold: false });
  }

  /**
   * What Razorpay currently believes about a payment.
   *
   * The reconciliation path. A webhook that never arrived - dropped,
   * mis-delivered, sent while this service was restarting - leaves a
   * payment pending here and captured there, and asking is the only way
   * to find out.
   */
  /**
   * A refund of part of a split payment, for a caller that has reversed the right
   * transfers itself (S4-MKT-22). Razorpay's docs say `reverse_all` cannot pick
   * whose money to take on a partial refund across several linked accounts.
   */
  async refundWithoutReversal(input: { paymentId: string; amountPaise: number; notes?: Record<string, string> }): Promise<RazorpayRefund> {
    const config = this.must();
    return this.call<RazorpayRefund>(config, 'POST', `/payments/${encodeURIComponent(input.paymentId)}/refund`, {
      amount: input.amountPaise,
      ...(input.notes ? { notes: input.notes } : {}),
    });
  }

  /** Takes this much of a transfer back from its linked account, to the platform's balance. */
  async reverseTransfer(input: { transferId: string; amountPaise: number; notes?: Record<string, string> }): Promise<void> {
    const config = this.must();
    await this.call(config, 'POST', `/transfers/${encodeURIComponent(input.transferId)}/reversals`, {
      amount: input.amountPaise,
      ...(input.notes ? { notes: input.notes } : {}),
    });
  }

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
    destination: SchoolDestination;
    maxAmountPaise: number;
    frequency: string;
    startAt: number;
    expireBy: number;
    notes?: Record<string, string>;
  }): Promise<RazorpayOrder> {
    /*
     * The registration rupee is money taken from a family too, so it goes
     * to the school like any other - a rupee per registration resting with
     * the platform is still money resting with the platform. Whether Route
     * accepts `transfers` on an authorisation order has not been checked
     * against a live account; if it does not, registration fails loudly at
     * the first live attempt rather than quietly paying the platform.
     */
    const transfers = schoolTransfers(input.destination, input.amountPaise, transferNotes(input));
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
      transfers,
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
   * The Route transfers created in a window, with the linked account's
   * settlement each went out in.
   *
   * Not `GET /settlements`. That lists the *platform's* own payouts, and
   * with every rupee transferred to a school there should be nothing of a
   * school's in it at all - reading it per school, as this module once did,
   * would have recorded the platform's payouts in every school's ledger. A
   * school's money settles from its linked account, and the transfer is
   * the thing that names both the account and the settlement.
   *
   * Platform-wide: the API has no filter by recipient that this codebase
   * relies on, so the caller filters to the one school it is acting for.
   * Paged until a short page, and capped, because a window in fee season
   * across every school is large; `complete` says whether the cap was hit.
   *
   * Seconds, as their API counts.
   */
  async listTransfers(input: { from: number; to: number }): Promise<{
    items: RazorpayTransfer[];
    complete: boolean;
  }> {
    const config = this.must();
    const items: RazorpayTransfer[] = [];
    for (let page = 0; page < TRANSFER_PAGES; page += 1) {
      const query =
        `expand[]=recipient_settlement&from=${input.from}&to=${input.to}` +
        `&count=${TRANSFER_PAGE}&skip=${page * TRANSFER_PAGE}`;
      const body = await this.call<{ items?: RazorpayTransfer[] }>(
        config,
        'GET',
        `/transfers?${query}`,
      );
      const got = body.items ?? [];
      items.push(...got);
      if (got.length < TRANSFER_PAGE) return { items, complete: true };
    }
    this.logger.error(
      `More than ${TRANSFER_PAGES * TRANSFER_PAGE} transfers in one window; the rest were not read.`,
    );
    return { items, complete: false };
  }

  /**
   * Every transfer one linked-account settlement paid out.
   *
   * A settlement found through the window may also carry transfers created
   * before the window opened, and matching only the ones the window saw
   * would report a settlement as disagreeing with itself.
   */
  async transfersInSettlement(settlementId: string): Promise<RazorpayTransfer[]> {
    const config = this.must();
    const items: RazorpayTransfer[] = [];
    for (let page = 0; page < TRANSFER_PAGES; page += 1) {
      const query =
        `recipient_settlement_id=${encodeURIComponent(settlementId)}` +
        `&count=${TRANSFER_PAGE}&skip=${page * TRANSFER_PAGE}`;
      const body = await this.call<{ items?: RazorpayTransfer[] }>(
        config,
        'GET',
        `/transfers?${query}`,
      );
      const got = body.items ?? [];
      items.push(...got);
      if (got.length < TRANSFER_PAGE) break;
    }
    return items;
  }

  /**
   * Returning a captured payment, in full, and taking it back from the
   * school it was transferred to.
   *
   * Against Razorpay's payment id - the `pay_` one a capture carries - not
   * the order, because a refund is of money that arrived and an order is only
   * the request for it. Full, never partial: the one caller is a course
   * refund, which takes the whole entitlement back and so returns the whole
   * amount.
   *
   * `reverse_all: 1` is what makes the refund come out of the school's
   * linked account rather than the platform's balance. Without it Route
   * refunds from the platform and leaves the transfer standing, so the
   * family is repaid with the platform's money and the school keeps the
   * fee - the platform holding (negative) school money is the same breach
   * as holding positive school money.
   *
   * On a network sale with a commission (ADR-0015) it reverses both legs:
   * the seller's from the seller's linked account and the commission from
   * the platform's, so each party returns what it received.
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
        reverse_all: 1,
        ...(input.notes ? { notes: input.notes } : {}),
      },
    );
  }

  /**
   * The Route transfers made from one captured payment, with what has been
   * reversed of each (S2-PAY-07).
   *
   * How a refund is checked against the school's side: a refund that took
   * the money back from the school shows as `amount_reversed` on the
   * transfer, and one that left the transfer standing does not.
   */
  async transfersForPayment(paymentId: string): Promise<RazorpayTransfer[]> {
    const config = this.must();
    const body = await this.call<{ items?: RazorpayTransfer[] }>(
      config,
      'GET',
      `/payments/${encodeURIComponent(paymentId)}/transfers`,
    );
    return body.items ?? [];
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

  // ------------------------------------------------ a creator's linked account

  /*
   * Route's linked-account onboarding (S4-PAY-01, ADR-0020): four calls on
   * Razorpay's v2 API - the account, its stakeholder, a request for the Route
   * product, and the product's settlement bank account. The caller records
   * each id as it comes back, so a retry resumes rather than repeating.
   *
   * What was not verified, because there is no live Route account (as
   * ADR-0007 and ADR-0009 record for the order calls): the exact fields
   * Route requires of an individual, whether it refuses a second account with
   * the same `reference_id` (this sends the creator's KYC row id, so a retry
   * after a lost answer at least names the same creator), the category and
   * subcategory a course creator belongs under, and the activation_status
   * words. Nothing here logs what it sends: the PAN, the account number and
   * the address go to Route and nowhere else, and a refusal is logged as
   * Route's description only (see `call`).
   */

  async createLinkedAccount(input: {
    referenceId: string;
    email: string;
    phone: string;
    legalName: string;
    pan: string;
    address: LinkedAccountAddress;
  }): Promise<{ id: string; status?: string | undefined }> {
    const config = this.must();
    return this.call(config, 'POST', '/accounts', {
      email: input.email,
      // Route takes the national number; the + and country code are ours.
      phone: input.phone.replace(/^\+91/, ''),
      type: 'route',
      reference_id: input.referenceId,
      legal_business_name: input.legalName,
      business_type: 'individual',
      contact_name: input.legalName,
      profile: {
        category: 'education',
        subcategory: 'elearning',
        addresses: {
          registered: {
            street1: input.address.street,
            street2: input.address.street,
            city: input.address.city,
            state: input.address.state,
            postal_code: input.address.postalCode,
            country: 'IN',
          },
        },
      },
      legal_info: { pan: input.pan },
    }, 'v2');
  }

  async createStakeholder(
    accountId: string,
    input: { name: string; email: string; pan: string },
  ): Promise<{ id: string }> {
    const config = this.must();
    return this.call(config, 'POST', `/accounts/${encodeURIComponent(accountId)}/stakeholders`, {
      name: input.name,
      email: input.email,
      kyc: { pan: input.pan },
    }, 'v2');
  }

  async requestRouteProduct(accountId: string): Promise<{ id: string; activation_status?: string }> {
    const config = this.must();
    return this.call(config, 'POST', `/accounts/${encodeURIComponent(accountId)}/products`, {
      product_name: 'route',
      tnc_accepted: true,
    }, 'v2');
  }

  /** The bank account Route settles to. Sent on every submission: a bank change is this call again. */
  async setSettlementAccount(
    accountId: string,
    productId: string,
    input: { accountNumber: string; ifsc: string; beneficiaryName: string },
  ): Promise<{ id: string; activation_status?: string }> {
    const config = this.must();
    return this.call(
      config,
      'PATCH',
      `/accounts/${encodeURIComponent(accountId)}/products/${encodeURIComponent(productId)}`,
      {
        settlements: {
          account_number: input.accountNumber,
          ifsc_code: input.ifsc,
          beneficiary_name: input.beneficiaryName,
        },
        tnc_accepted: true,
      },
      'v2',
    );
  }

  private async call<T>(
    config: RazorpayConfig,
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    body?: unknown,
    version: 'v1' | 'v2' = 'v1',
  ): Promise<T> {
    const auth = Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64');

    /*
     * Bounded, always (S2-PAY-06). A call with no deadline waits as long as
     * the aggregator does, and on fee-deadline evening that is every request
     * that touches money queued behind one slow vendor. The signal covers
     * reading the body too, so a server that sends headers and then stalls
     * is cut off at the same moment as one that never answers.
     */
    const signal = AbortSignal.timeout(config.timeoutMs);
    let response: Response;
    let text: string;
    try {
      const root = version === 'v2' ? v2Base(config.baseUrl) : config.baseUrl;
      response = await fetch(`${root}${path}`, {
        method,
        headers: {
          authorization: `Basic ${auth}`,
          ...(body ? { 'content-type': 'application/json' } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal,
      });
      text = await response.text();
    } catch (error) {
      /*
       * No answer: timed out, refused, reset. Whether the aggregator acted
       * on the request is unknown, which is why every caller that changes
       * anything there is written so that asking again is safe.
       */
      const timedOut = signal.aborted;
      const reason = timedOut
        ? `no answer within ${config.timeoutMs} ms`
        : ((error as Error).message ?? 'unreachable');
      this.logger.error(`Razorpay ${method} ${path.split('?')[0]} -> ${reason}`);
      throw new RazorpayUnavailableError(reason, timedOut);
    }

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
      this.logger.error(`Razorpay ${method} ${path.split('?')[0]} -> ${response.status}: ${described}`);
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

/**
 * The aggregator did not answer: the deadline passed, or the connection
 * failed. Distinct from RazorpayError, which is an answer - a refusal - and
 * is not worth retrying unchanged. This one is: nothing here recorded a
 * result, and every caller is written so that asking again is safe.
 */
export class RazorpayUnavailableError extends Error {
  constructor(
    readonly detail: string,
    readonly timedOut: boolean,
  ) {
    super(`Razorpay did not answer: ${detail}`);
    this.name = 'RazorpayUnavailableError';
  }
}

/**
 * How long one call may take, in milliseconds.
 *
 * Ten seconds by default: well past the aggregator's ordinary answer and well
 * short of the load balancer's idle timeout, so a stalled call comes back as
 * our error rather than the gateway's. `RAZORPAY_TIMEOUT_MS` changes it, and
 * a value that is not a positive whole number is ignored rather than turned
 * into "no deadline".
 */
export const DEFAULT_TIMEOUT_MS = 10_000;

function timeoutFrom(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

/** Where a creator's linked account lives, as Route's onboarding asks for it. Passed through, never stored. */
export interface LinkedAccountAddress {
  street: string;
  city: string;
  /** The state's name, as Route takes it. */
  state: string;
  postalCode: string;
}

/**
 * Razorpay's v2 API (linked accounts) beside the v1 base: `.../v1` becomes
 * `.../v2`, and a base with no version (a test's fake) gains `/v2`.
 */
export function v2Base(baseUrl: string): string {
  return `${baseUrl.replace(/\/v1\/?$/, '').replace(/\/$/, '')}/v2`;
}

/** Route's documented page size ceiling for transfers, and how many pages a window may take. */
const TRANSFER_PAGE = 100;
const TRANSFER_PAGES = 200;

/**
 * What the school's dashboard can tie a transfer back to: our receipt.
 * Never an amount or a name - a transfer's notes are read by more people
 * than this database is.
 */
function transferNotes(input: { receipt: string }): Record<string, string> {
  return { receipt: input.receipt };
}

/**
 * A refusal may quote back what it refused. Since a creator's onboarding
 * sends a PAN and a bank account number (S4-PAY-01), anything shaped like
 * either is taken out before the description reaches a log line, an
 * exception or the database.
 */
export function scrub(text: string): string {
  return text
    .replace(/[A-Za-z]{5}[0-9]{4}[A-Za-z]/g, '[PAN]')
    .replace(/[0-9]{8,}/g, '[number]')
    .slice(0, 300);
}

/** Razorpay's `{ error: { description } }`, or the status on its own. */
function describe(text: string): string {
  try {
    const body = JSON.parse(text) as { error?: { description?: string; code?: string } };
    return scrub(body.error?.description ?? body.error?.code ?? 'no description');
  } catch {
    return 'unreadable body';
  }
}

/**
 * What a caller is told when the aggregator gave no answer, or said no.
 *
 * 503 for no answer - timed out, unreachable - because asking again is
 * exactly right: nothing was recorded as open and nothing was charged. 502
 * for a refusal, which the same request will meet again. Anything else is
 * not the aggregator's and passes through as it was.
 */
export function aggregatorError(error: unknown, what: string): unknown {
  if (error instanceof RazorpayUnavailableError) {
    return new ServiceUnavailableException(
      `The payment aggregator did not answer in time, so no ${what} was opened and nothing ` +
        'was charged. Try again in a moment.',
    );
  }
  if (error instanceof RazorpayError) {
    return new BadGatewayException(
      `The payment aggregator refused the ${what}: ${error.detail}. Nothing was charged.`,
    );
  }
  return error;
}
