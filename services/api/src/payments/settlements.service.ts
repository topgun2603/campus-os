import { Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { rupees } from '../finance/finance.service';
import { CourseSalesService } from './course-sales.service';
import { Razorpay } from './razorpay';
import type { RazorpayReconRow } from './razorpay';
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
 * out and writes that down beside what this database says was
 * collected - which is the whole job, because those two records are
 * kept by different people and the only useful question is whether they
 * agree.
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
        `SELECT id, provider, provider_account_ref, account_label, status FROM payout_account`,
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
   */
  async setAccount(body: SetPayoutAccount): Promise<PayoutAccount> {
    await this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{ provider_account_ref: string }>(
        'SELECT provider_account_ref FROM payout_account',
      );
      const before = rows[0]?.provider_account_ref ?? null;

      await client.query(
        `INSERT INTO payout_account (tenant_id, provider, provider_account_ref, account_label, status)
         VALUES (app_current_tenant_id(), $1, $2, $3, $4)
         ON CONFLICT (tenant_id) DO UPDATE
            SET provider = excluded.provider,
                provider_account_ref = excluded.provider_account_ref,
                account_label = excluded.account_label,
                status = excluded.status`,
        [PROVIDER, body.providerAccountRef, body.accountLabel ?? null, body.status ?? 'pending'],
      );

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
        after: { providerAccountRef: body.providerAccountRef, status: body.status ?? 'pending' },
      });
    });

    const saved = await this.account();
    if (!saved) throw new NotFoundException('The payout account could not be saved.');
    return saved;
  }

  // --------------------------------------------------- what actually landed

  /**
   * Ask the aggregator what it has paid out, and write it down.
   *
   * Two calls, because Razorpay publishes two things: the payouts, and
   * separately the report saying which payments were in each. Both are
   * needed - the first alone tells a school money arrived without
   * telling them what it was.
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

    const payouts = await this.razorpay.listSettlements({ from, to });
    const result: ImportResult = {
      fetched: payouts.length,
      recorded: 0,
      matched: 0,
      unmatched: 0,
      needsAttention: [],
    };

    const idOf = new Map<string, string>();

    for (const payout of payouts) {
      const settledOn = new Date(payout.created_at * 1000).toISOString().slice(0, 10);
      const gross = payout.amount + payout.fees + payout.tax;

      const saved = await this.db.mutate<{ id: string | undefined; created: boolean }>(async (client, audit) => {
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
            payout.fees,
            payout.tax,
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
            after: { providerRef: payout.id, netPaise: payout.amount, feePaise: payout.fees },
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
      });

      if (!saved.id) continue;
      if (saved.created) result.recorded += 1;
      idOf.set(payout.id, saved.id);
    }

    if (payouts.length === 0) return result;

    // The recon report, a day at a time, because that is how it is
    // published rather than by choice.
    const days_ = daysBetween(from, to);
    const recon: RazorpayReconRow[] = [];
    for (const day of days_) {
      try {
        recon.push(...(await this.razorpay.settlementRecon(day)));
      } catch (error) {
        // One unreadable day does not abandon the rest of the window.
        this.logger.warn(
          `Recon for ${day.year}-${day.month}-${day.day}: ${(error as Error).message}`,
        );
      }
    }

    const { matched, unmatched } = await this.matchPayments(recon, idOf);
    result.matched = matched;
    result.unmatched = unmatched;

    for (const settlement of await this.list()) {
      if (!settlement.reconciled) result.needsAttention.push(settlement.id);
    }

    return result;
  }

  /**
   * Put each payment in the payout it went out in.
   *
   * Matched on the order id rather than the aggregator's payment id,
   * because that is what a payment row here carries: one order is one
   * row, and a family may make several attempts against it.
   *
   * A payment only moves to settled if it succeeded. A recon line for
   * something this database has no record of is counted and not
   * invented - among refunds and adjustments, which legitimately are
   * not payments, a genuine payment would be money the aggregator paid
   * out that we never recorded collecting, and that is a person's
   * problem rather than a service's.
   *
   * Three outcomes rather than two, and the third is the one worth
   * naming: a payment already placed in this payout is neither matched
   * nor unmatched, it is finished. The report is fetched a day at a
   * time over a window that deliberately overlaps previous runs, so
   * seeing a line twice is the normal case - counting the repeat as
   * "unmatched" would report a discrepancy on every single import.
   */
  private async matchPayments(
    recon: readonly RazorpayReconRow[],
    idOf: ReadonlyMap<string, string>,
  ): Promise<{ matched: number; unmatched: number }> {
    /*
     * Deduplicated by the line's own id before anything is counted.
     *
     * The report is fetched a day at a time across a window that
     * overlaps previous runs, so the same line can legitimately arrive
     * more than once in one pass. Left as-is, a single unmatched line
     * would be reported once per day fetched - a figure a person reads
     * and acts on, inflated by an implementation detail.
     */
    const lines = [
      ...new Map(
        recon
          .filter((row) => row.type === 'payment' && row.settlement_id)
          .map((row) => [row.entity_id, row]),
      ).values(),
    ];
    if (lines.length === 0) return { matched: 0, unmatched: 0 };

    return this.db.mutate(async (client, audit) => {
      let matched = 0;
      let unmatched = 0;
      let creatorSharesOwed = 0;

      for (const line of lines) {
        const settlementId = idOf.get(line.settlement_id ?? '');
        const orderId = line.order_id;
        if (!settlementId || !orderId) {
          unmatched += 1;
          continue;
        }

        const { rows } = await client.query<{ id: string; settlement_id: string | null }>(
          `SELECT id, settlement_id FROM payment
            WHERE provider = $1 AND provider_ref = $2 AND status = 'succeeded'`,
          [PROVIDER, orderId],
        );
        const payment = rows[0];

        if (!payment) {
          unmatched += 1;
          continue;
        }

        if (payment.settlement_id === settlementId) {
          // Already placed in this payout, by an earlier run or by an
          // earlier day of this one. Finished, not a discrepancy.
          continue;
        }

        if (payment.settlement_id) {
          /*
           * Placed in a different payout. Not something to fix by
           * moving it: one payment cannot have arrived in the bank
           * twice, so one of the two reports is wrong and a person has
           * to find out which.
           */
          this.logger.warn(
            `Payment for order ${orderId} is already in another settlement; leaving it alone.`,
          );
          unmatched += 1;
          continue;
        }

        await client.query(
          `UPDATE payment
              SET settlement_id = $1,
                  escrow_state = 'settled',
                  settled_at = coalesce(settled_at, now())
            WHERE id = $2`,
          [settlementId, payment.id],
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
          `${matched} payments settled, ${unmatched} lines unmatched` +
          (creatorSharesOwed ? `, ${creatorSharesOwed} creator shares now owed` : ''),
        after: { matched, unmatched, creatorSharesOwed },
      });

      return { matched, unmatched };
    });
  }

  async list(): Promise<Settlement[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<SettlementRow>(
        `SELECT s.id, s.provider_ref, s.gross_paise, s.fee_paise, s.tax_paise, s.net_paise,
                s.settled_on::text, s.status,
                count(p.id)::int AS payments,
                coalesce(sum(p.amount_paise), 0)::bigint AS matched_paise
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
                coalesce(sum(p.amount_paise), 0)::bigint AS matched_paise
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

/** Every calendar day the window touches, in the aggregator's shape. */
function daysBetween(from: number, to: number): { year: number; month: number; day: number }[] {
  const out: { year: number; month: number; day: number }[] = [];
  const start = new Date(from * 1000);
  start.setUTCHours(0, 0, 0, 0);
  for (let t = start.getTime(); t <= to * 1000; t += 24 * 60 * 60 * 1000) {
    const d = new Date(t);
    out.push({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
  }
  return out;
}

interface AccountRow {
  id: string;
  provider: string;
  provider_account_ref: string;
  account_label: string | null;
  status: string;
}

function toAccount(row: AccountRow): PayoutAccount {
  return {
    id: row.id,
    provider: row.provider,
    providerAccountRef: row.provider_account_ref,
    accountLabel: row.account_label,
    status: row.status,
    payingOut: row.status === 'active',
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
