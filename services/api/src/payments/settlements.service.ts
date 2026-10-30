import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { isSupportSession } from '../authz/scope.service';
import { DatabaseService } from '../database/database.service';
import { currentRequestId } from '../observability/request-context';
import { rupees } from '../finance/finance.service';
import { CourseSalesService } from './course-sales.service';
import {
  activationStands,
  askRoute,
  recordedWord,
  recordWord,
  refuseActivation,
  ROUTE_ACCOUNT_WORDS,
  statusWord,
  WORD_COLUMNS,
} from './payout-word';
import type { Heard, Word, WordRow } from './payout-word';
import { Razorpay } from './razorpay';
import type { RazorpaySettlement, RazorpayTransfer } from './razorpay';
import type {
  ImportResult,
  PayoutAccount,
  Settlement,
  SetPayoutAccount,
} from './settlements.dto';

const PROVIDER = 'razorpay';

/**
 * The money leaving the aggregator and reaching the school.
 *
 * One leg, per `ADR-0009`: there is no split to perform here, and this
 * service never moves money. It reads what the aggregator says it paid
 * the school's linked account and writes that down beside what this
 * database says was collected - which is the whole job, because those two
 * records are kept by different people and the only useful question is
 * whether they agree.
 *
 * Two rules shape everything below.
 *
 * **Their report is the fact; ours is the claim.** Nothing here derives
 * a settlement total from our own payments. A schema or a service that
 * computed it would make the two agree by construction and destroy the
 * only thing the comparison is for.
 *
 * **A disagreement is reported, never resolved.** Where a payout's
 * total does not match the payments matched into it, the payout is
 * recorded, the mismatch is named, and nothing is adjusted. Resolving
 * that by overwriting one number with the other is how a ledger stops
 * being evidence.
 */
@Injectable()
export class SettlementsService {
  private readonly logger = new Logger(SettlementsService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly razorpay: Razorpay,
    private readonly courseSales: CourseSalesService,
  ) {}

  // ------------------------------------------------- where the money goes

  async account(): Promise<PayoutAccount | null> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<AccountRow>(
        `SELECT id, provider, provider_account_ref, account_label, status, aggregator_status,
                aggregator_status_at
           FROM payout_account`,
      );
      const row = rows[0];
      return row ? toAccount(row) : null;
    });
  }

  /**
   * One account per school, so this replaces rather than adds.
   *
   * A school changing bank is an ordinary thing, and a second row would
   * make "where did this term's fees go" a question with no answer. The
   * old reference is not kept: the settlements already recorded are the
   * history, and they say what arrived rather than where it was sent.
   *
   * **Which linked account is the platform operators' onboarding path, and
   * only theirs** (S2-PAY-13). Inside a support session this writes the
   * account as it always has. A school's own staff may correct the label or
   * the status of the account already recorded, but naming a different
   * account - the first one included - takes two people: a proposal, and a
   * second approver (`PayoutProposalsService`). So does raising its status
   * to active (S1-API-29); lowering it does not.
   *
   * **And active only on the aggregator's word** (S2-PAY-19). Whoever asks
   * for it - two people or an operator - Route is asked first, and the
   * account becomes active only if Route says that linked account is
   * activated (or said so before, when it cannot be asked now).
   */
  async setAccount(body: SetPayoutAccount): Promise<PayoutAccount> {
    const wanted = body.status ?? 'pending';
    // Asked before the transaction, never inside it: a slow aggregator must
    // not hold the account's row lock.
    const heard = wanted === 'active' ? await askRoute(this.razorpay, body.providerAccountRef) : null;
    const refused = await this.db
      .mutate(async (client, audit): Promise<Heard | null> => {
      const { rows } = await client.query<WordRow>(
        `SELECT ${WORD_COLUMNS} FROM payout_account FOR UPDATE`,
      );
      const before = rows[0]?.provider_account_ref ?? null;

      if (!isSupportSession() && before !== body.providerAccountRef) {
        throw new ForbiddenException(
          'Changing which linked account this school is paid into needs a second approver. ' +
            'Propose the account instead, and another member of staff who may approve ' +
            'payments approves it.',
        );
      }
      /*
       * Nor may one person make the account active (S1-API-29). Active is
       * what lets the school collect, what undoes a suspension somebody made
       * on purpose, and the only KYC evidence the network's C4 check reads -
       * so it takes the same two people as changing the account. Lowering the
       * status stays one person's act: it is the safe direction.
       */
      if (!isSupportSession() && (body.status ?? 'pending') === 'active' && rows[0]?.status !== 'active') {
        throw new ForbiddenException(
          'Making the payout account active needs a second approver. Propose it with the ' +
            'status active, and another member of staff who may approve payments approves it.',
        );
      }

      const word = wordAbout(rows[0], body.providerAccountRef, heard);
      if (heard) {
        const otherwise = await activationStands(client, audit, rows[0], word, heard);
        if (otherwise) return otherwise;
      }
      await writeAccount(client, {
        ref: body.providerAccountRef,
        label: body.accountLabel ?? null,
        status: wanted,
        word,
      });

      /*
       * The audit line names both, and that is deliberate. Changing
       * where a school's fees are paid is the single most valuable
       * thing an attacker could do in this system, and "somebody
       * changed the payout account" is not an audit trail - "somebody
       * changed it from this to that, at this time" is.
       */
      audit({
        action: 'settlement.account_set',
        entityType: 'payout_account',
        summary: `Fees settle to ${body.accountLabel ?? body.providerAccountRef}`,
        before: before ? { providerAccountRef: before } : undefined,
        after: {
          providerAccountRef: body.providerAccountRef,
          status: wanted,
          aggregatorStatus: word?.status ?? null,
        },
      });
      return null;
      })
      .catch((error: unknown) => {
        /*
         * Another school already names this linked account (0053). Two
         * schools sharing one is how one school's fees land in the other's
         * bank, so it is refused - and said plainly, because the likeliest
         * cause is an id pasted from the wrong onboarding email.
         */
        if ((error as { constraint?: string }).constraint === 'payout_account_ref_one_school') {
          throw new ConflictException(
            'That linked account is already recorded for another school. One linked account ' +
              'pays one school; check the id with the aggregator.',
          );
        }
        throw error;
      });
    if (refused) refuseActivation(refused);

    const saved = await this.account();
    if (!saved) throw new NotFoundException('The payout account could not be saved.');
    return saved;
  }

  // ------------------------------------------------- the aggregator's word

  /** Route's answer about `ref`, for a person's request to make it active. Writes nothing. */
  ask(ref: string): Promise<Heard> {
    return askRoute(this.razorpay, ref);
  }

  /**
   * Ask Route about the account in force and follow its answer: a pending
   * account it has activated becomes active, an active one it no longer has
   * drops to pending. One person may do this - it can only ever make the
   * status what the aggregator says. When Route cannot be asked, nothing
   * changes.
   */
  async refreshAccount(): Promise<PayoutAccount> {
    const current = await this.account();
    if (!current) {
      throw new UnprocessableEntityException(
        'This school has no payout account yet, so there is nothing to ask the aggregator about.',
      );
    }
    const heard = await this.ask(current.providerAccountRef);
    if (heard.kind === 'word') {
      await this.db.mutate((client, audit) => recordWord(client, audit, heard.word, 'asked'));
    } else if (heard.kind === 'unreachable') {
      throw new ServiceUnavailableException(
        'Razorpay could not be asked about this linked account just now. Nothing was changed; ' +
          'what it last said still stands.',
      );
    } else {
      throw new UnprocessableEntityException(
        `Razorpay did not recognise this linked account (${heard.detail}). Check the id with the aggregator.`,
      );
    }
    const saved = await this.account();
    if (!saved) throw new NotFoundException('The payout account could not be read.');
    return saved;
  }

  /**
   * A Route `account.*` webhook about a school's linked account. The school is
   * found by the account id we recorded (0205) - never by anything else the
   * payload says - and `null` means no school names it, so the caller can try
   * a creator's. Replay-safe: an older word, or the same word again, changes
   * nothing.
   */
  async applyAccountWebhook(event: {
    event: string;
    account_id?: string;
    created_at?: number;
    payload?: { account?: { entity?: { id?: string } }; merchant_product?: { entity?: { merchant_id?: string } } };
  }): Promise<'applied' | 'ignored' | 'unknown' | null> {
    const status = statusWord(event.event.split('.').pop());
    const ref =
      event.payload?.account?.entity?.id ?? event.payload?.merchant_product?.entity?.merchant_id ?? event.account_id;
    if (!status || !ROUTE_ACCOUNT_WORDS.has(status) || !ref || !/^acc_[A-Za-z0-9_]{1,40}$/.test(ref)) return null;

    const school = await this.db.resolvePayoutAccountByRef(PROVIDER, ref);
    if (!school) return null;
    const at = Number.isSafeInteger(event.created_at) ? new Date((event.created_at as number) * 1000) : new Date();
    return this.db.mutateAsTenant(
      { tenantId: school.tenantId, actorLabel: 'Razorpay webhook', requestId: currentRequestId() },
      (client, audit) => recordWord(client, audit, { status, ref, at }, 'webhook'),
    );
  }

  // --------------------------------------------------- what actually landed

  /**
   * Ask the aggregator what it has paid this school, and write it down.
   *
   * Read from the school's side of Route, not the platform's. Every order
   * carries one transfer to the school's linked account (S2-PAY-05), and it
   * is the linked account that settles to the school's bank - so a school's
   * settlements are found through the transfers made to it, each of which
   * names the settlement it went out in. The platform's own payout list
   * (`GET /settlements`) is the platform's money and is never read here;
   * reading it per school recorded the platform's payouts in every school's
   * ledger, which is what this replaced.
   *
   * Attributed to this school twice over. Only transfers whose recipient is
   * an account this school's own payments were sent to are considered, and
   * a transfer is only matched to a payment that row level security says is
   * this school's - so another school's settlement can neither be recorded
   * here nor have a payment of ours placed in it.
   */
  async importSettlements(days: number): Promise<ImportResult> {
    const account = await this.account();
    if (!account) {
      // Not "import nothing". A school with no payout account is not a
      // school with no settlements; it is a school nobody finished
      // onboarding, and that is worth saying out loud.
      throw new UnprocessableEntityException(
        'This school has no payout account yet, so there is nothing for the aggregator ' +
          'to have paid out. Record the linked account first.',
      );
    }

    const to = Math.floor(Date.now() / 1000);
    const from = to - days * 24 * 60 * 60;

    const { mine, awaiting } = await this.destinations(account.providerAccountRef);
    const window = await this.razorpay.listTransfers({ from, to });
    if (!window.complete) {
      this.logger.error('The transfer window was larger than one import reads; narrow it.');
    }

    /*
     * This school's settled transfers, grouped by the settlement they went
     * out in. A transfer with no settlement yet is money still on its way
     * to the school - held, and picked up by a later pass.
     */
    const bySettlement = new Map<string, RazorpaySettlement>();
    for (const transfer of window.items) {
      if (!mine.has(transfer.recipient)) continue;
      const settlement = transfer.recipient_settlement;
      if (!settlement?.id) continue;
      bySettlement.set(settlement.id, settlement);
    }

    const result: ImportResult = {
      fetched: bySettlement.size,
      recorded: 0,
      matched: 0,
      unmatched: 0,
      needsAttention: [],
      misdirected: [],
      transferFailed: [],
      refundLeftTransfer: [],
    };

    const idOf = new Map<string, string>();

    for (const payout of bySettlement.values()) {
      const settledOn = new Date(payout.created_at * 1000).toISOString().slice(0, 10);
      const gross = payout.amount + (payout.fees ?? 0) + (payout.tax ?? 0);

      const saved = await this.db.mutate<{ id: string | undefined; created: boolean }>(
        async (client, audit) => {
          const { rows } = await client.query<{ id: string }>(
            `INSERT INTO settlement
               (tenant_id, provider, provider_ref, gross_paise, fee_paise, tax_paise, net_paise,
                settled_on, status, provider_payload)
             VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT (tenant_id, provider, provider_ref) DO NOTHING
             RETURNING id`,
            [
              PROVIDER,
              payout.id,
              gross,
              payout.fees ?? 0,
              payout.tax ?? 0,
              payout.amount,
              settledOn,
              statusOf(payout.status),
              JSON.stringify(payout),
            ],
          );

          const created = rows[0]?.id;
          if (created) {
            audit({
              action: 'settlement.recorded',
              entityType: 'settlement',
              entityId: created,
              summary: `${rupees(payout.amount)} settled on ${settledOn}`,
              after: {
                providerRef: payout.id,
                netPaise: payout.amount,
                feePaise: payout.fees ?? 0,
              },
            });
            return { id: created, created: true };
          }

          /*
           * Already imported. Reading it back rather than failing,
           * because a run that overlaps the last one is the normal case -
           * the window is days wide precisely so that nothing is missed,
           * which means most of what it fetches has been seen.
           */
          const { rows: existing } = await client.query<{ id: string }>(
            'SELECT id FROM settlement WHERE provider = $1 AND provider_ref = $2',
            [PROVIDER, payout.id],
          );
          audit({
            action: 'settlement.already_recorded',
            entityType: 'settlement',
            entityId: existing[0]?.id,
            summary: 'A payout already recorded was fetched again.',
          });
          return { id: existing[0]?.id, created: false };
        },
      );

      if (!saved.id) continue;
      if (saved.created) result.recorded += 1;
      idOf.set(payout.id, saved.id);
    }

    /*
     * The transfers worth looking at: this school's settled ones, and any
     * transfer - to whatever account - made from one of this school's
     * payments that has not settled yet. The second kind is how a payment
     * whose money went somewhere its order did not name is found at all:
     * filtering by this school's accounts alone would never see it.
     */
    const transfers = new Map<string, RazorpayTransfer>();
    for (const transfer of window.items) {
      const settledToUs = mine.has(transfer.recipient) && transfer.recipient_settlement?.id;
      if (settledToUs || awaiting.has(transfer.source)) {
        transfers.set(transfer.id, {
          ...transfer,
          recipient_settlement_id:
            transfer.recipient_settlement_id ?? transfer.recipient_settlement?.id ?? null,
        });
      }
    }

    /*
     * Everything each settlement paid out, not only what this window saw.
     * A settlement can carry transfers created before the window opened,
     * and matching only the visible ones would report it as disagreeing
     * with itself. One unreadable settlement falls back to what the window
     * showed rather than abandoning the rest.
     */
    for (const settlementId of bySettlement.keys()) {
      try {
        for (const transfer of await this.razorpay.transfersInSettlement(settlementId)) {
          if (!mine.has(transfer.recipient)) continue;
          transfers.set(transfer.id, {
            ...transfer,
            recipient_settlement_id: transfer.recipient_settlement_id ?? settlementId,
          });
        }
      } catch (error) {
        this.logger.warn(`Transfers in ${settlementId}: ${(error as Error).message}`);
      }
    }

    const { matched, unmatched, misdirected } = await this.matchTransfers(
      [...transfers.values()],
      idOf,
    );
    result.matched = matched;
    result.unmatched = unmatched;
    result.misdirected = misdirected;

    for (const settlement of await this.list()) {
      if (!settlement.reconciled) result.needsAttention.push(settlement.id);
    }

    await this.checkRefundReversals();
    const troubled = await this.transferTrouble();
    result.transferFailed = troubled.failed;
    result.refundLeftTransfer = troubled.notReversed;

    return result;
  }

  /**
   * Whether each refunded payment's transfer was taken back from the school
   * (S2-PAY-07).
   *
   * A refund made through this API reverses the transfer (`reverse_all`). One
   * made at Razorpay's dashboard does so only if whoever made it asked, and
   * when they did not the family was repaid out of the platform's balance
   * while the school kept the fee - the platform holding (negative) school
   * money, which ADR-0007 forbids in either sign. Nothing about the refund
   * itself says which happened; the transfer's `amount_reversed` does.
   *
   * Asked per payment rather than through the import's window, because a
   * refund can come months after the transfer was made. Only payments whose
   * reversal is not yet confirmed are asked about, so the cost is the
   * refunds still in question, not every refund ever made. One that cannot
   * be read is asked again on the next pass.
   */
  private async checkRefundReversals(): Promise<void> {
    const refunded = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        branch_id: string;
        status: string;
        amount_paise: string;
        transfer_account_ref: string;
        transfer_status: string | null;
        platform_leg_account_ref: string | null;
        platform_leg_paise: string;
        platform_leg_status: string | null;
        captured: string;
        at_aggregator: string | null;
      }>(
        `SELECT id, branch_id, status, amount_paise, transfer_account_ref, transfer_status,
                platform_leg_account_ref, platform_leg_paise, platform_leg_status,
                provider_payload -> 'capture' ->> 'id' AS captured,
                provider_payload -> 'refundedAtAggregator' ->> 'amountRefunded' AS at_aggregator
           FROM payment
          WHERE provider = $1
            AND transfer_account_ref IS NOT NULL
            AND provider_payload -> 'capture' ->> 'id' IS NOT NULL
            AND (status = 'refunded' OR provider_payload ? 'refundedAtAggregator')
            AND transfer_status IS DISTINCT FROM 'reversed'
            AND transfer_status IS DISTINCT FROM 'failed'
          ORDER BY created_at`,
        [PROVIDER],
      );
      return rows;
    });

    for (const row of refunded) {
      let transfers: RazorpayTransfer[];
      try {
        transfers = await this.razorpay.transfersForPayment(row.captured);
      } catch (error) {
        this.logger.warn(`Transfers of ${row.id}: ${(error as Error).message}`);
        continue;
      }

      // Only the legs this payment's order named: the school's, and a network
      // sale's commission leg to the platform (ADR-0015). Anything to another
      // account is the misdirection the window check reports.
      const toSchool = transfers.filter((t) => t.recipient === row.transfer_account_ref);
      if (toSchool.length === 0) continue;
      const platformLegPaise = Number(row.platform_leg_paise);
      const toPlatform = row.platform_leg_account_ref
        ? transfers.filter((t) => t.recipient === row.platform_leg_account_ref)
        : [];
      const reversed = (legs: RazorpayTransfer[]) =>
        legs.reduce((sum, t) => sum + Number(t.amount_reversed ?? 0), 0);

      const schoolReversedPaise = reversed(toSchool);
      const platformReversedPaise = reversed(toPlatform);
      const reversedPaise = schoolReversedPaise + platformReversedPaise;
      const refundedPaise =
        row.status === 'refunded' ? Number(row.amount_paise) : Number(row.at_aggregator ?? 0);
      const verdict = legsReversed({
        amountPaise: Number(row.amount_paise),
        platformLegPaise,
        refundedPaise,
        schoolReversedPaise,
        platformReversedPaise,
      });
      // The platform leg's own reading: reversed in full, or left standing.
      const platformVerdict =
        platformLegPaise > 0 && refundedPaise >= Number(row.amount_paise)
          ? platformReversedPaise >= platformLegPaise
            ? 'reversed'
            : 'not_reversed'
          : null;
      if (
        verdict === row.transfer_status &&
        (platformVerdict === null || platformVerdict === row.platform_leg_status)
      ) {
        continue;
      }

      await this.db.mutate(async (client, audit) => {
        await client.query(
          `UPDATE payment SET transfer_status = $2,
                  platform_leg_status = coalesce($3, platform_leg_status)
            WHERE id = $1`,
          [row.id, verdict, platformVerdict],
        );
        if (verdict === 'not_reversed') {
          this.logger.error(
            `Payment ${row.id}: ${refundedPaise} paise refunded, ${reversedPaise} taken back ` +
              `from ${row.transfer_account_ref}` +
              (platformLegPaise > 0 ? ` and ${row.platform_leg_account_ref}.` : '.'),
          );
        }
        // Which leg was left standing, when it was only the platform's.
        const onlyPlatformLeft =
          verdict === 'not_reversed' &&
          platformVerdict === 'not_reversed' &&
          schoolReversedPaise >= Number(row.amount_paise) - platformLegPaise;
        audit({
          action: verdict === 'reversed' ? 'payment.transfer_reversed' : 'payment.refund_left_transfer',
          entityType: 'payment',
          entityId: row.id,
          branchId: row.branch_id,
          summary:
            verdict === 'reversed'
              ? platformLegPaise > 0
                ? 'The refund was taken back from the school’s linked account and the ' +
                  'platform’s commission leg.'
                : 'The refund was taken back from the school’s linked account.'
              : onlyPlatformLeft
                ? `The refund was taken back from the school, but the platform’s commission of ` +
                  `${rupees(platformLegPaise)} was not reversed: the platform kept a commission ` +
                  'on a sale that was refunded.'
                : `${rupees(refundedPaise)} was refunded but only ${rupees(reversedPaise)} was taken ` +
                  'back from the school: the family was repaid with money that was not the ' +
                  'school’s, and the school still holds the fee.',
          after: {
            refundedPaise,
            reversedPaise,
            account: row.transfer_account_ref,
            transferRefs: toSchool.map((t) => t.id),
            ...(platformLegPaise > 0
              ? {
                  schoolReversedPaise,
                  platformLegPaise,
                  platformReversedPaise,
                  platformAccount: row.platform_leg_account_ref,
                  platformTransferRefs: toPlatform.map((t) => t.id),
                }
              : {}),
          },
        });
      });
    }
  }

  /** This school's payments whose transfer failed, or outlived its refund. */
  private async transferTrouble(): Promise<{ failed: string[]; notReversed: string[] }> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{ id: string; transfer_status: string }>(
        `SELECT id, transfer_status FROM payment
          WHERE transfer_status IN ('failed', 'not_reversed')
          ORDER BY created_at`,
      );
      return {
        failed: rows.filter((r) => r.transfer_status === 'failed').map((r) => r.id),
        notReversed: rows.filter((r) => r.transfer_status === 'not_reversed').map((r) => r.id),
      };
    });
  }

  /**
   * Two sets, both read under row level security and so both this school's
   * alone.
   *
   * `mine`: the linked accounts this school's money has been sent to -
   * today's, and any earlier one its payments still name, because a school
   * that changed bank still has transfers settling from the old account.
   *
   * `awaiting`: what a transfer from one of this school's unsettled payments
   * would name as its source - the order id, or the captured attempt's id.
   */
  private async destinations(
    current: string,
  ): Promise<{ mine: Set<string>; awaiting: Set<string> }> {
    return this.db.withCurrentTenant(async (client) => {
      const accounts = await client.query<{ ref: string }>(
        `SELECT DISTINCT transfer_account_ref AS ref FROM payment
          WHERE provider = $1 AND transfer_account_ref IS NOT NULL`,
        [PROVIDER],
      );
      const pending = await client.query<{ order_ref: string; captured: string | null }>(
        `SELECT provider_ref AS order_ref, provider_payload -> 'capture' ->> 'id' AS captured
           FROM payment
          WHERE provider = $1 AND provider_ref IS NOT NULL AND settlement_id IS NULL
            AND status = 'succeeded'`,
        [PROVIDER],
      );
      const awaiting = new Set<string>();
      for (const row of pending.rows) {
        awaiting.add(row.order_ref);
        if (row.captured) awaiting.add(row.captured);
      }
      return { mine: new Set([current, ...accounts.rows.map((row) => row.ref)]), awaiting };
    });
  }

  /**
   * Put each payment in the settlement its transfer went out in.
   *
   * A transfer is matched to a payment by its source - the order id this
   * database keeps, or the captured attempt's id - and then checked three
   * ways before anything moves, because each is a different way for money
   * to be in the wrong place:
   *
   * - **the account** must be the one the payment's own order named. A
   *   transfer to anywhere else is not this payment's money arriving, and
   *   is the one discrepancy that would mean a school was paid another's
   *   fees;
   * - **the amount** must be the school's leg: the whole payment, less a
   *   network sale's commission leg where there is one (ADR-0015). That leg
   *   is recognised by its own account and amount and never settles here;
   * - **the payment** must have succeeded here.
   *
   * Anything that fails is counted as unmatched and left alone. Resolving
   * it by moving a number is how a ledger stops being evidence.
   *
   * A payment already placed in this settlement is neither matched nor
   * unmatched, it is finished. Windows overlap on purpose, so seeing a
   * transfer twice is the normal case.
   */
  private async matchTransfers(
    transfers: readonly RazorpayTransfer[],
    idOf: ReadonlyMap<string, string>,
  ): Promise<{ matched: number; unmatched: number; misdirected: string[] }> {
    if (transfers.length === 0) return { matched: 0, unmatched: 0, misdirected: [] };

    return this.db.mutate(async (client, audit) => {
      let matched = 0;
      let unmatched = 0;
      let creatorSharesOwed = 0;
      const misdirected: string[] = [];

      for (const transfer of transfers) {
        if (!transfer.source) {
          unmatched += 1;
          continue;
        }

        const { rows } = await client.query<{
          id: string;
          status: string;
          amount_paise: string;
          settlement_id: string | null;
          transfer_account_ref: string | null;
          transfer_ref: string | null;
          transfer_status: string | null;
          platform_leg_account_ref: string | null;
          platform_leg_paise: string;
          platform_leg_status: string | null;
        }>(
          `SELECT id, status, amount_paise, settlement_id, transfer_account_ref, transfer_ref,
                  transfer_status, platform_leg_account_ref, platform_leg_paise,
                  platform_leg_status
             FROM payment
            WHERE provider = $1
              AND (provider_ref = $2 OR provider_payload -> 'capture' ->> 'id' = $2)`,
          [PROVIDER, transfer.source],
        );
        const payment = rows[0];

        if (!payment || payment.status !== 'succeeded') {
          unmatched += 1;
          continue;
        }

        /*
         * The commission leg of a network sale (ADR-0015): to the platform
         * account the order named, for exactly the leg. It is the platform's
         * money and never part of the school's settlement, so it is neither
         * matched nor a discrepancy - only its outcome is noted, once.
         */
        if (
          payment.platform_leg_account_ref &&
          payment.platform_leg_account_ref === transfer.recipient &&
          Number(transfer.amount) === Number(payment.platform_leg_paise)
        ) {
          const legSaid =
            transfer.status === 'failed' ? 'failed' : transfer.status === 'processed' ? 'processed' : null;
          if (
            legSaid &&
            (payment.platform_leg_status === null ||
              (payment.platform_leg_status === 'failed' && legSaid === 'processed'))
          ) {
            await client.query(
              `UPDATE payment SET platform_leg_status = $2, platform_leg_ref = coalesce(platform_leg_ref, $3)
                WHERE id = $1`,
              [payment.id, legSaid, transfer.id],
            );
            audit({
              action: legSaid === 'failed' ? 'payment.platform_leg_failed' : 'payment.platform_leg_processed',
              entityType: 'payment',
              entityId: payment.id,
              summary:
                legSaid === 'failed'
                  ? 'The platform’s commission leg did not reach the platform’s linked account.'
                  : 'The platform’s commission leg reached the platform’s linked account.',
              after: { transferRef: transfer.id, sentTo: transfer.recipient, from: 'import' },
            });
          }
          continue;
        }

        if (payment.transfer_account_ref !== transfer.recipient) {
          // Money for this payment went to an account its order did not
          // name. Loud, because it is the case this whole item exists for,
          // and on the payment's own trail as well as the run's.
          this.logger.error(
            `Payment ${payment.id}: transfer ${transfer.id} went to ${transfer.recipient}, ` +
              `not ${payment.transfer_account_ref ?? 'any account'}.`,
          );
          audit({
            action: 'payment.transfer_misdirected',
            entityType: 'payment',
            entityId: payment.id,
            summary: 'The aggregator transferred this payment to an account its order did not name.',
            after: {
              transferRef: transfer.id,
              sentTo: transfer.recipient,
              orderNamed: payment.transfer_account_ref,
            },
          });
          misdirected.push(payment.id);
          unmatched += 1;
          continue;
        }

        /*
         * What Route says of the transfer itself (S2-PAY-07): the import is
         * the second way a failed transfer is noticed, for when the webhook
         * was never delivered. Moves forward only, as the webhook does -
         * unknown to failed or processed, and failed to processed when Route
         * retried it.
         */
        const said =
          transfer.status === 'failed' ? 'failed' : transfer.status === 'processed' ? 'processed' : null;
        if (
          said &&
          said !== payment.transfer_status &&
          (payment.transfer_status === null ||
            (payment.transfer_status === 'failed' && said === 'processed'))
        ) {
          await client.query(
            `UPDATE payment SET transfer_status = $2, transfer_ref = coalesce(transfer_ref, $3)
              WHERE id = $1`,
            [payment.id, said, transfer.id],
          );
          if (said === 'failed') {
            this.logger.error(`Payment ${payment.id}: transfer ${transfer.id} failed.`);
          }
          audit({
            action: said === 'failed' ? 'payment.transfer_failed' : 'payment.transfer_processed',
            entityType: 'payment',
            entityId: payment.id,
            summary:
              said === 'failed'
                ? 'The transfer of this payment to the school’s linked account failed: the ' +
                  'money has not reached the school.'
                : 'The transfer reached the school’s linked account.',
            after: { transferRef: transfer.id, sentTo: transfer.recipient, from: 'import' },
          });
        }
        // A failed transfer is money that did not leave; nothing to settle.
        if (said === 'failed') {
          unmatched += 1;
          continue;
        }

        // Not settled yet: on its way to the school, and a later pass
        // will place it. Neither matched nor a discrepancy.
        if (!transfer.recipient_settlement_id) continue;

        const settlementId = idOf.get(transfer.recipient_settlement_id);
        if (!settlementId) {
          unmatched += 1;
          continue;
        }

        // The school's leg: the whole payment, less a network sale's
        // commission leg where it has one (ADR-0015).
        const schoolLeg = Number(payment.amount_paise) - Number(payment.platform_leg_paise);
        if (Number(transfer.amount) !== schoolLeg) {
          this.logger.warn(
            `Payment ${payment.id}: transfer ${transfer.id} is ${transfer.amount}, ` +
              `the school's leg is ${schoolLeg}.`,
          );
          unmatched += 1;
          continue;
        }

        if (payment.settlement_id === settlementId) {
          // Already placed in this settlement, by an earlier run or by an
          // earlier page of this one. Finished, not a discrepancy.
          continue;
        }

        if (payment.settlement_id) {
          /*
           * Placed in a different settlement. Not something to fix by
           * moving it: one payment cannot have arrived in the bank twice,
           * so one of the two reports is wrong and a person has to find
           * out which.
           */
          this.logger.warn(
            `Payment ${payment.id} is already in another settlement; leaving it alone.`,
          );
          unmatched += 1;
          continue;
        }

        await client.query(
          `UPDATE payment
              SET settlement_id = $1,
                  escrow_state = 'settled',
                  settled_at = coalesce(settled_at, now()),
                  transfer_ref = coalesce(transfer_ref, $3)
            WHERE id = $2`,
          [settlementId, payment.id, transfer.id],
        );
        matched += 1;

        // A course sale's creator share becomes owed by the school the
        // moment the money reaches the school, and not before (ADR-0009:
        // the split is a ledger fact, so it follows the one leg).
        creatorSharesOwed += await this.courseSales.settledWithin(client, payment.id);
      }

      audit({
        action: 'settlement.payments_matched',
        entityType: 'settlement',
        summary:
          `${matched} payments settled, ${unmatched} transfers unmatched` +
          (creatorSharesOwed ? `, ${creatorSharesOwed} creator shares now owed` : '') +
          (misdirected.length ? `, ${misdirected.length} sent to an account their order did not name` : ''),
        after: { matched, unmatched, creatorSharesOwed, misdirected },
      });

      return { matched, unmatched, misdirected };
    });
  }

  async list(): Promise<Settlement[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<SettlementRow>(
        `SELECT s.id, s.provider_ref, s.gross_paise, s.fee_paise, s.tax_paise, s.net_paise,
                s.settled_on::text, s.status,
                count(p.id)::int AS payments,
                coalesce(sum(p.amount_paise - p.platform_leg_paise), 0)::bigint AS matched_paise
           FROM settlement s
           LEFT JOIN payment p ON p.settlement_id = s.id
          GROUP BY s.id
          ORDER BY s.settled_on DESC
          LIMIT 200`,
      );
      return rows.map(toSettlement);
    });
  }

  async get(id: string): Promise<Settlement> {
    const row = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<SettlementRow>(
        `SELECT s.id, s.provider_ref, s.gross_paise, s.fee_paise, s.tax_paise, s.net_paise,
                s.settled_on::text, s.status,
                count(p.id)::int AS payments,
                coalesce(sum(p.amount_paise - p.platform_leg_paise), 0)::bigint AS matched_paise
           FROM settlement s
           LEFT JOIN payment p ON p.settlement_id = s.id
          WHERE s.id = $1
          GROUP BY s.id`,
        [id],
      );
      return rows[0];
    });
    if (!row) throw new NotFoundException('No such settlement.');
    return toSettlement(row);
  }
}

/** Razorpay's settlement statuses onto the three this schema allows. */
function statusOf(status: string): string {
  switch (status) {
    case 'processed':
      return 'processed';
    case 'failed':
      return 'failed';
    case 'reversed':
      return 'reversed';
    default:
      // 'created' and anything new. Recorded as processed would be a
      // lie about money; this is the honest bucket until it settles.
      return 'failed';
  }
}

interface AccountRow {
  id: string;
  provider: string;
  provider_account_ref: string;
  account_label: string | null;
  status: string;
  aggregator_status: string | null;
  aggregator_status_at: Date | null;
}

/** The word a write should carry: Route's fresh answer, else what it said before of this account. */
export function wordAbout(row: WordRow | undefined, ref: string, heard: Heard | null): Word | null {
  if (heard?.kind === 'word' && heard.word.ref === ref) return heard.word;
  return recordedWord(row, ref);
}

/**
 * The one write of a school's account, from the direct path and the
 * approval alike. The aggregator's word goes with it - a word about a
 * different account is not carried over - and 0205's trigger refuses an
 * active status the word does not support.
 */
export async function writeAccount(
  client: PoolClient,
  input: { ref: string; label: string | null; status: string; word: Word | null },
): Promise<void> {
  await client.query(
    `INSERT INTO payout_account
       (tenant_id, provider, provider_account_ref, account_label, status,
        aggregator_status, aggregator_account_ref, aggregator_status_at)
     VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (tenant_id) DO UPDATE
        SET provider = excluded.provider,
            provider_account_ref = excluded.provider_account_ref,
            account_label = excluded.account_label,
            status = excluded.status,
            aggregator_status = excluded.aggregator_status,
            aggregator_account_ref = excluded.aggregator_account_ref,
            aggregator_status_at = excluded.aggregator_status_at`,
    [
      PROVIDER,
      input.ref,
      input.label,
      input.status,
      input.word?.status ?? null,
      input.word ? input.ref : null,
      input.word?.at ?? null,
    ],
  );
}

function toAccount(row: AccountRow): PayoutAccount {
  return {
    id: row.id,
    provider: row.provider,
    providerAccountRef: row.provider_account_ref,
    accountLabel: row.account_label,
    status: row.status,
    // 0205: an active school account always has Route's activated behind it.
    payingOut: row.status === 'active',
    aggregatorStatus: row.aggregator_status,
    aggregatorStatusAt: row.aggregator_status_at?.toISOString() ?? null,
  };
}

interface SettlementRow {
  id: string;
  provider_ref: string;
  gross_paise: string;
  fee_paise: string;
  tax_paise: string;
  net_paise: string;
  settled_on: string;
  status: string;
  payments: number;
  matched_paise: string;
}

function toSettlement(row: SettlementRow): Settlement {
  const gross = Number(row.gross_paise);
  const matched = Number(row.matched_paise);
  return {
    id: row.id,
    providerRef: row.provider_ref,
    grossPaise: gross,
    feePaise: Number(row.fee_paise),
    taxPaise: Number(row.tax_paise),
    netPaise: Number(row.net_paise),
    net: rupees(Number(row.net_paise)),
    settledOn: row.settled_on,
    status: row.status,
    payments: row.payments,
    matchedPaise: matched,
    // Only once something has been matched. A payout whose recon report
    // has not been read yet is not a discrepancy, it is unfinished, and
    // calling it one would cry wolf on every import.
    reconciled: matched === 0 || matched === gross,
  };
}

/**
 * Whether a refund took the money back from every leg it went out on
 * (S2-PAY-07, and ADR-0015 for the second leg).
 *
 * A full refund is reversed only when the school's leg is reversed by its
 * whole amount and a network sale's commission leg by its whole amount: one
 * leg left standing is a party keeping money from a sale that was undone. A
 * partial refund made at the aggregator (never by this API) cannot say which
 * leg owed what, so the legs together must cover what was refunded.
 */
export function legsReversed(input: {
  amountPaise: number;
  platformLegPaise: number;
  refundedPaise: number;
  schoolReversedPaise: number;
  platformReversedPaise: number;
}): 'reversed' | 'not_reversed' {
  if (input.refundedPaise >= input.amountPaise) {
    const schoolLeg = input.amountPaise - input.platformLegPaise;
    return input.schoolReversedPaise >= schoolLeg && input.platformReversedPaise >= input.platformLegPaise
      ? 'reversed'
      : 'not_reversed';
  }
  return input.schoolReversedPaise + input.platformReversedPaise >= input.refundedPaise
    ? 'reversed'
    : 'not_reversed';
}