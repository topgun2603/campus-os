# 9. A payment settles in one leg, to the school

Date: 2026-09-18 · Status: accepted · resolves `DEC-08`

## Context

`ADR-0007` chose Razorpay Route and deliberately left half of `DEC-02`
unanswered, which became `DEC-08`: **how many legs does a payment split into,
and what constrains each?**

A leg is a destination. Route can settle one parent's payment into several
bank accounts at once — the school's, a transport contractor's, ours — and the
money never rests with the platform either way. The registry had assumed three
legs since it was written: *school, vendor and platform, with the platform leg
a percentage.* Nobody chose that. It was a placeholder that had survived long
enough to look like a decision.

It could not stay a placeholder, because the number of legs is the schema
rather than a setting. One leg is two columns on `payment` and a settlement
that either arrived or did not. A variable number is a `payment_split` child
table, a constraint that the legs sum exactly to the payment, a rule for who
takes the leftover paisa when a percentage does not divide, per-leg
reconciliation, and a refund path that claws money back from parties who have
already been paid.

The owner answered on 18 September: **one leg.**

## Decision

**Every rupee a parent pays settles to the school, in one leg, to the school's
own Route linked account.**

No vendor leg. No platform leg. The split at settlement is a split of one.

Three things follow, and they are the decision as much as the sentence above
is.

**The platform is paid outside the payment rail.** A school is billed for the
software, rather than having a commission taken out of the fees a parent paid.
That is where `S4-PLT-01` already points — tenants, plans, MRR — and it needs
no code on the collection path this slice.

**Money the school is holding for somebody else is a ledger fact, not a
settlement fact.** A board's examination fee and, later, a vendor's share of a
marketplace order arrive in the school's account and are a liability from the
moment they land. `S2-DAT-02` already says so: `ledger_account.is_pass_through`
exists precisely to make "how much of our bank balance is actually ours"
answerable. Paying the board is then the school's own outward payment, which is
a thing schools already do and already reconcile.

**One leg is not a pooled account.** Each school is still its own Route linked
account, money is attributed to them at capture, and it settles to their bank.
The non-negotiable — *funds never rest with the platform* — is untouched, and
is in fact easier to hold with one leg than with three.

## Consequences

- **`S2-PAY-03` gets smaller and changes shape.** It is no longer "school,
  vendor and platform legs". It is: onboard each school as a linked account,
  attribute the payment to them, and move `escrow_state` from `held` to
  `settled` against Razorpay's own settlement report. Retitled and re-estimated
  from 4 days to 3 in the same change as this ADR.
- **Three pieces of schema are now not needed:** a per-leg child table, a
  sum-to-the-total constraint, and a rounding rule. Each was a place to be
  subtly wrong about somebody's money.
- **Refunds stay answerable.** A refunded payment has one party to return money
  from. Nothing has to be clawed back from a vendor who has been paid and a
  platform that has taken its cut — which is the case that turns a refund into
  a reconciliation problem.
- **Reconciliation is one number against one number.** `S2-OPS-02` compares
  what Razorpay says it settled with what this database says was collected,
  per school, per cycle. With legs it would have been that comparison per leg,
  and a mismatch would not say which leg was wrong.
- **This is the ADR to supersede, not edit, when the marketplace arrives.**
  `S4-MKT-01` introduces vendors with their own KYC, and a vendor taking their
  share directly out of a parent's payment becomes a real question then. What
  would have to change is written above: the child table, the sum constraint,
  the rounding rule, per-leg refunds. Reopening it with that list in hand is
  cheaper than carrying the machinery through three slices unused.
- **If the platform is ever to take a per-payment cut, that supersedes this
  too.** It is a commercial decision with tax consequences — GST on the
  commission, TDS — and it belongs in its own record rather than arriving as a
  column.

## Rejected

**Three legs: school, vendor, platform, with the platform leg a percentage.**
The standing assumption. Rejected on three grounds. There is no vendor entity
in this product until slice 4, so two of the three legs would be built for
nobody. A commission taken out of school fees is a negotiation with every
school signed, and a line on an invoice they show their trustees. And it is the
version that forces the rounding rule — one percent of ₹25,000.50 is not a
whole number of paise, and *somebody* has to take the remainder, forever,
consistently, provably.

**A flat per-transaction platform fee.** The same objection with a smaller
number, and it still puts the platform on the settlement path for the sake of a
few rupees a payment.

**Vendor legs now, platform billing later.** Halfway, and it buys the expensive
half. The child table and the sum constraint are the cost, and they are paid in
full for one vendor or for three.

## Addendum, 2026-10-22: how the one leg is sent, held and released (`S2-PAY-05`)

The decision above said where the money goes and not how it gets there, and
the code had not done it: orders were created with no transfer at all, so every
capture would have settled into the platform's own account. `S2-PAY-05` fixed
that before any money moved. Where this ADR was silent, these are the choices
made, each the conservative one.

- **The leg is a Route transfer on the order.** Every order - a fee, a mandate
  debit, a course sale, and the mandate registration rupee - carries exactly one
  entry in `transfers`: the school's linked account, the whole order amount,
  `INR`. The amount is never a caller's to choose; the client computes it from
  the order, so a transfer smaller than the payment cannot be built. A course
  sale's creator share and its GST go to the school with everything else; the
  creator is paid by the school as a ledger fact, as above.
- **No hold.** `on_hold: false`, sent explicitly. The transfer settles on the
  aggregator's ordinary cycle, and `escrow_state` stays `held` until the
  school's own settlement report says it went out. Holding at the aggregator
  would make the platform the party that decides when a school is paid - the
  float ADR-0007 rejects, in another shape. There is no refund window on any
  sale today that a hold would protect; if one is introduced, a hold until it
  closes (`on_hold_until`) is the change to make, and it belongs in its own
  record.
- **Only an active linked account collects.** No account, or one that is
  `pending` or `suspended`, means the school can invoice and cannot open a
  payment. ADR-0007 named only the missing account; refusing `pending` too is
  stricter than it required, because whether Route accepts a transfer to an
  account still in KYC has not been checked.
- **One linked account is one school's.** Unique across tenants in the
  database, so two schools cannot name the same account and one school's fees
  cannot land in another's bank by a pasted id.
- **A refund reverses the transfer** (`reverse_all`), so a family is repaid
  out of the school's linked account rather than the platform's balance.
- **Reconciliation reads the school's side.** A school's settlements are found
  through the transfers made to its linked account, each naming the settlement
  it went out in; the platform's own payout list is never read per school. A
  transfer that went to an account its order did not name is flagged on the
  payment and never settled.

What was not verified, because there is no live Razorpay account: the exact
transfer `source` for order transfers (matched as the order id or the captured
payment id), whether Route accepts `transfers` on a UPI AutoPay registration
order, how a refund behaves when the linked account's balance cannot cover the
reversal, and who bears the payment and transfer fees when the whole amount is
transferred. Each is written down where the code depends on it.
