import type { PoolClient } from 'pg';
import { DEFAULT_CHANNELS, type Channel } from '../notifications/events';

/**
 * What the fee-default model is allowed to read, computed from the school's
 * own ledger and outbox (S4-AI-06).
 *
 * The lists below are the whole of it, and services/ai/ai_gateway/fee_default.py
 * holds the same lists: its input models forbid anything else, and refuse any
 * key naming a protected attribute. Both sides' tests pin them.
 *
 * Deliberately absent: the child's and guardians' names, gender, religion,
 * caste or community, any category or concession scheme (a concession can
 * encode a reserved category), address, class and section, and every amount
 * in rupees - an amount is a proxy for a family's income. What is left is how
 * this family has paid this school: late or on time, in parts or whole, and
 * whether reminders were followed by a payment.
 */
export const BILL_FEATURES = ['daysOverdue', 'shareUnpaid', 'paymentsOnThisBill', 'remindersSentThisBill'] as const;
export const HISTORY_FEATURES = ['pastBills', 'pastBillsPaidLate', 'averageDaysLate', 'pastBillsPaidInParts'] as const;
export const CHANNEL_FACTS = ['allowed', 'reachable', 'sent', 'followedByPayment'] as const;
export const TOP_LEVEL = ['asOf', 'bill', 'history', 'usualPaymentHour', 'guardians'] as const;

type Facts = Record<(typeof CHANNEL_FACTS)[number], boolean | number>;

export interface GuardianFacts {
  readonly userId: string;
  readonly push: Facts;
  readonly whatsapp: Facts;
  readonly sms: Facts;
}

export interface FeeDefaultInputs {
  readonly asOf: string;
  readonly bill: Record<(typeof BILL_FEATURES)[number], number>;
  readonly history: Record<(typeof HISTORY_FEATURES)[number], number>;
  readonly usualPaymentHour: number | null;
  readonly guardians: readonly GuardianFacts[];
}

/** The bill a model may be asked about, and where it sits. */
export interface OpenBill {
  readonly invoiceId: string;
  readonly studentId: string;
  readonly branchId: string;
}

/** A reminder is "followed by a payment" when money arrives on that bill within this. */
const FOLLOWED_WITHIN = "interval '7 days'";

/**
 * The inputs for one overdue bill, or null when it is not overdue and owed
 * (settled, voided, a draft, not yet due) - there is nothing to ask about.
 *
 * Read on the caller's transaction, under row level security: another
 * school's bill reads as no bill.
 */
export async function featuresFor(client: PoolClient, invoiceId: string, asOf: Date): Promise<FeeDefaultInputs | null> {
  const { rows: bills } = await client.query<{
    student_id: string;
    days_overdue: number;
    share_unpaid: number;
    payments_on_this_bill: number;
    reminders_sent_this_bill: number;
    past_bills: number;
    past_bills_paid_late: number;
    average_days_late: number;
    past_bills_paid_in_parts: number;
    usual_payment_hour: number | null;
  }>(
    `WITH bill AS (
       SELECT i.id, i.student_id, i.due_on, i.net_paise, i.paid_paise,
              ($2::timestamptz AT TIME ZONE 'Asia/Kolkata')::date AS today
         FROM invoice i
        WHERE i.id = $1
          AND i.status IN ('issued', 'part_paid')
          AND i.net_paise > i.paid_paise
     ),
     earlier AS (
       SELECT o.id, o.due_on,
              CASE WHEN o.paid_paise >= o.net_paise
                   THEN coalesce((SELECT max(p.paid_at AT TIME ZONE 'Asia/Kolkata')::date
                                    FROM payment p
                                   WHERE p.invoice_id = o.id AND p.status = 'succeeded'), o.due_on)
              END AS settled_on,
              (SELECT count(*) FROM payment p
                WHERE p.invoice_id = o.id AND p.status = 'succeeded')::int AS parts
         FROM invoice o, bill b
        WHERE o.student_id = b.student_id
          AND o.id <> b.id
          AND o.status IN ('issued', 'part_paid', 'paid')
          AND o.net_paise > 0
          AND o.due_on < b.today
     )
     SELECT b.student_id,
            (b.today - b.due_on)::int AS days_overdue,
            ((b.net_paise - b.paid_paise)::float8 / b.net_paise) AS share_unpaid,
            (SELECT count(*) FROM payment p
              WHERE p.invoice_id = b.id AND p.status = 'succeeded')::int AS payments_on_this_bill,
            (SELECT count(DISTINCT n.created_at::date) FROM notification n
              WHERE n.event_kind = 'fee_due' AND n.status = 'sent'
                AND n.payload -> 'ref' ->> 'invoiceId' = b.id::text)::int AS reminders_sent_this_bill,
            (SELECT count(*) FROM earlier)::int AS past_bills,
            (SELECT count(*) FROM earlier e
              WHERE e.settled_on IS NULL OR e.settled_on > e.due_on)::int AS past_bills_paid_late,
            coalesce((SELECT avg(greatest(0, coalesce(e.settled_on, b.today) - e.due_on)) FROM earlier e), 0)::float8
              AS average_days_late,
            (SELECT count(*) FROM earlier e WHERE e.parts > 1)::int AS past_bills_paid_in_parts,
            (SELECT mode() WITHIN GROUP (ORDER BY extract(hour FROM p.paid_at AT TIME ZONE 'Asia/Kolkata')::int)
               FROM payment p JOIN invoice o ON o.id = p.invoice_id
              WHERE o.student_id = b.student_id AND p.status = 'succeeded' AND p.paid_at IS NOT NULL)
              AS usual_payment_hour
       FROM bill b
      WHERE b.due_on < b.today`,
    [invoiceId, asOf.toISOString()],
  );
  const bill = bills[0];
  if (!bill) return null;

  const { rows: guardians } = await client.query<{
    user_id: string;
    has_phone: boolean;
    has_device: boolean;
    push: boolean | null;
    whatsapp: boolean | null;
    sms: boolean | null;
  }>(
    `SELECT g.user_id,
            (u.phone IS NOT NULL) AS has_phone,
            EXISTS (SELECT 1 FROM device_token d WHERE d.user_id = g.user_id) AS has_device,
            np.push, np.whatsapp, np.sms
       FROM student_guardian g
       JOIN app_user u ON u.id = g.user_id AND u.status <> 'disabled'
       LEFT JOIN notification_preference np ON np.user_id = g.user_id AND np.event_kind = 'fee_due'
      WHERE g.student_id = $1
      ORDER BY g.user_id`,
    [bill.student_id],
  );

  const { rows: history } = await client.query<{
    user_id: string;
    channel: Channel;
    sent: number;
    followed: number;
  }>(
    `SELECT n.user_id, n.channel, count(*)::int AS sent,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM payment p
               WHERE p.invoice_id::text = n.payload -> 'ref' ->> 'invoiceId'
                 AND p.status = 'succeeded'
                 AND p.paid_at BETWEEN n.sent_at AND n.sent_at + ${FOLLOWED_WITHIN}))::int AS followed
       FROM notification n
      WHERE n.event_kind = 'fee_due' AND n.status = 'sent' AND n.user_id = ANY($1::uuid[])
      GROUP BY n.user_id, n.channel`,
    [guardians.map((g) => g.user_id)],
  );
  const past = new Map(history.map((h) => [`${h.user_id}:${h.channel}`, h]));

  return {
    asOf: asOf.toISOString(),
    bill: {
      daysOverdue: bill.days_overdue,
      shareUnpaid: Math.round(Number(bill.share_unpaid) * 10_000) / 10_000,
      paymentsOnThisBill: bill.payments_on_this_bill,
      remindersSentThisBill: bill.reminders_sent_this_bill,
    },
    history: {
      pastBills: bill.past_bills,
      pastBillsPaidLate: bill.past_bills_paid_late,
      averageDaysLate: Math.round(Number(bill.average_days_late) * 10) / 10,
      pastBillsPaidInParts: bill.past_bills_paid_in_parts,
    },
    usualPaymentHour: bill.usual_payment_hour === null ? null : Number(bill.usual_payment_hour),
    guardians: guardians.map((g) => {
      const facts = (channel: Channel, reachable: boolean): Facts => {
        const h = past.get(`${g.user_id}:${channel}`);
        return {
          allowed: g[channel] ?? DEFAULT_CHANNELS[channel],
          reachable,
          sent: h?.sent ?? 0,
          followedByPayment: h?.followed ?? 0,
        };
      };
      return {
        userId: g.user_id,
        push: facts('push', g.has_device),
        whatsapp: facts('whatsapp', g.has_phone),
        sms: facts('sms', g.has_phone),
      };
    }),
  };
}
