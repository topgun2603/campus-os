# 15. The platform's commission on a network sale is a second Route leg

Date: 2026-10-28 · Status: accepted · `S2-PAY-14` · owner decisions C2 and C3
of 2026-10-27 · supersedes [ADR-0009](0009-one-settlement-leg.md) **for
network course sales only**

## Context

ADR-0009 settles every rupee a family pays to the school, in one Route leg, and
says in its consequences that a per-payment platform cut "supersedes this too"
and "belongs in its own record rather than arriving as a column". This is that
record.

ADR-0014 made the network catalogue: an open learner buys a school's course,
the school is the supplier on the tax invoice, and the order, payment and
entitlement live in the seller's tenant. It left one seam open - "a commission
or a statutory withholding is a second leg on the same order, decided where the
transfer is built, and recorded on the order beside the split".

The owner answered on 2026-10-27:

- **C3** - the platform takes a commission on network course sales: a
  percentage, the rate to be set later, and configurable.
- **C2** - sell from day one, without waiting for the chartered accountant's
  view on TCS under section 52 and section 9(5) of the CGST Act (owner question
  A12). The owner accepts that risk.

Nothing else changes. A school's own fees, mandates and in-school course sales
keep ADR-0009's single leg. The platform is still paid for the software outside
the payment rail (`S4-PLT-01`); this is a marketplace commission on sales the
platform's catalogue made, which a school opts into by offering a course to the
network.

## Decision

### Who supplies what

There are two supplies in one network sale, and each has its own supplier.

| Supply | Supplier | Recipient | Invoice | Where it is recorded |
| --- | --- | --- | --- | --- |
| The course | The seller (a school, or the platform's own seller tenant) | The open learner | The seller's tax invoice, on its series, under its GSTIN (ADR-0012, ADR-0014) | `course_order` in the seller's tenant, unchanged |
| The commission | The platform | The seller | The platform's tax invoice to the seller, B2B, so the seller can take the input tax credit | `course_order.commission_*` in the seller's tenant; the platform's invoice is `S2-PAY-15` |

The learner's invoice does not change. They pay the seller's price plus the
seller's GST, exactly as they were shown. The commission is something the
**seller** pays the platform out of its own proceeds; the learner never sees it
and is never charged it.

The commission is a supply of a service by the platform to a registered seller,
so it carries GST of its own. The place of supply of a B2B service is the
recipient's location (IGST Act s.12(2)(a)): the seller's state. The rate is held
beside the commission rate (default 18%) and the SAC is the CA's to confirm.

### The rate is a row, not a constant

`network_commission`, in the **open tenant** (migration 0100). The open tenant
is the platform's own, holds everything else about the network, and is the one
our checkout already reads before it reaches into a seller (ADR-0014). Each row
is one set of terms from a moment onward:

- `rate_bp` - the commission, in basis points of the course's taxable value;
- `gst_rate_bp` - GST on the commission;
- `platform_account_ref` - the Route linked account the commission leg goes to;
- `effective_from` - when it starts to apply.

Rows are inserted, never updated or deleted, so "what rate applied to this
sale" has one answer forever. The migration seeds **0%** with no account: until
the owner sets a rate, a network sale is exactly ADR-0014's single leg. A rate
above zero requires an account, by constraint, so a rate can never be turned on
with nowhere for the commission to go.

The checkout reads the terms in force in the open tenant and passes them into
the seller's transaction, as it already passes the seller's tenant id from a
catalogue entry we wrote. The seller's tenant never reads the open tenant and no
cross-tenant policy is added. The terms are **snapshotted onto the order**
(`commission_rate_bp`, `commission_gst_rate_bp`, the paise and the account), so
a rate change never alters an order already opened.

Who may change the rate is not built here. Changing it is a platform operator's
decision about every seller's money, and it gets a permission cell and a second
approver like a payout account change (`S2-PAY-13`), not a role name check:
that is `S2-PAY-16`. Until then a new rate is a migration, reviewed in a PR.

### The arithmetic, in paise

Kept in `sale-split.ts` beside the rest of the sale's arithmetic, as one pure
function, so the order, the payment and the transfers cannot each round their
own way.

1. **Commission = floor(taxable value × rate).** Of the price, never of the
   GST the learner paid: that is the exchequer's money, and a commission on it
   would be the platform taking a cut of tax. Floored, so a leftover fraction of
   a paisa stays with the seller - the same rule as the creator's share, for the
   same reason: the seller is the supplier and the party the money settles to.
2. **GST on the commission rounds half up**, on the commission as a whole, the
   convention a return is filed in.
3. **The platform leg = commission + its GST.** The seller's leg is the order
   total less the platform leg. The two legs sum to the order amount exactly,
   checked in code before the order is sent and in the database on the payment.
4. **The platform leg may not exceed what the seller keeps** - the price less
   the creator's share. A sale whose commission would eat into the GST the
   seller must remit, or into the creator's money, is refused at checkout and by
   constraint. With today's caps (creator share up to 100%) that is reachable,
   and a refusal is better than a seller remitting tax it never received.
5. **A zero commission is no leg.** Route refuses a transfer of nothing, and a
   rate that rounds to zero on a cheap course takes nothing. The order then
   carries one leg and records the rate it was opened under.

### The Route split

An order carries `transfers` that sum to the order amount, and nothing is left
in the platform's parent balance:

```
transfers: [
  { account: <seller's linked account>,  amount: total - platformLeg, on_hold: false },
  { account: <platform's linked account>, amount: platformLeg,         on_hold: false },
]
```

**The commission goes to a linked account of the platform's own, not into the
parent balance.** Leaving it untransferred would also pay the platform, and was
rejected: then an under-transfer bug and the commission look the same, and
"every rupee of the order is named to somebody" stops being checkable. With a
second leg it is checkable at three points - the transfers built in
`orderTransfers`, the payment row's constraint, and reconciliation, which
matches each leg to its own account and amount.

**Funds never rest with the platform beyond its commission.** The seller's leg
settles to the seller's bank on the aggregator's cycle exactly as before. The
platform leg is the platform's own revenue the moment it is captured. Neither
leg is held (`on_hold: false`), for ADR-0009's reason: the platform does not
decide when a school is paid.

The payment row records the platform leg beside the seller's
(`platform_leg_account_ref`, `platform_leg_paise`, `platform_leg_status`), and
the database checks that it is less than the payment, that a positive leg names
an account different from the seller's, and that a course payment's platform
leg equals its order's commission plus GST (migration 0101).

Reconciliation reads each leg as what it is:

- the **seller's settlement** matches the seller's leg, so a payment with a
  commission is matched against `amount - platformLeg`, not the whole amount;
- a transfer from a seller's payment **to the platform account its order named,
  for the platform leg's amount**, is the commission leg - recorded on the
  payment and never flagged as misdirected, and never placed in the seller's
  settlement. A transfer to any other account is still misdirection;
- a `transfer.processed` / `transfer.failed` webhook for the platform leg moves
  `platform_leg_status`, not the seller's `transfer_status`. A failed platform
  leg is the platform's own commission stuck in its parent balance - no
  school's money - so it is logged and audited, and does not fail the seller's
  payment.

### Refunds reverse both legs

A refund is full (ADR-0009 addendum; the network refund rule C7 is full too) and
is sent with `reverse_all: 1`. Route then reverses **every** transfer made from
the payment: the seller's leg from the seller's linked account and the platform
leg from the platform's. The family is repaid from the two parties who received
the money, in the proportions they received it; the platform's parent balance
neither pays nor keeps anything.

The refund check (`S2-PAY-07`) now asks it of each leg: a refunded payment is
`reversed` only when the seller's leg is reversed by its full amount **and** the
platform leg by its full amount. A refund made at the dashboard without
`reverse_all`, or one Route applied to only one leg, is `not_reversed`, and the
audit row says which leg was left standing. For a partial refund made at the
aggregator (never by this API) the two legs together must cover what was
refunded.

On the order, a refund records the commission reversed beside the creator's
and the seller's shares, so the seller's payout screen and the platform's
commission invoice (`S2-PAY-15`, which issues a credit note for it) read the
same fact.

### Tax: what is open, and accepted

- **TCS under CGST s.52.** If the platform is an "electronic commerce operator"
  that collects the consideration for the seller's supply, it must collect TCS
  (1% of the net taxable value) and file GSTR-8. Through Route the platform's
  merchant account does receive the payment before it is split, so the risk is
  real. **Open with the CA (owner question A12); the owner chose to sell from
  day one (C2) and accepts it.** If TCS applies, it is a third leg on the same
  order - withheld from the seller's leg to a platform account it is remitted
  from - and this ADR's leg machinery is the seam: one more row of terms, one
  more column pair on the order and the payment.
- **CGST s.9(5).** Makes the operator liable for the GST on notified services
  supplied through it. Education is not among the notified services as we read
  them, so the seller stays the person liable for the course's GST, as ADR-0014
  assumed. Also open with the CA, also accepted.
- **Income-tax s.194-O.** TDS by an e-commerce operator on the gross sales of
  an e-commerce participant. Same seam, same status.

## Rejected

**Leave the commission in the platform's parent balance.** One leg to the
seller of `total - commission`, the rest untransferred. Smaller, and it removes
the check that every rupee is named to somebody; a refund with `reverse_all`
would then repay the commission out of the parent balance while nothing records
that the platform gave it back.

**The platform as merchant of record, paying the seller a licence fee.**
ADR-0014's option B, rejected there: the seller's share would rest with the
platform between collection and payout, which is the float the handoff forbids.

**Commission on the GST-inclusive total.** A cut of tax collected for the
exchequer.

**Commission taken from the creator's share pro rata.** The creator is paid by
the seller as a ledger fact (ADR-0009); how the seller shares its costs with a
creator is the seller's business, not a split the platform imposes.

**A rate constant in code.** The owner set no rate, and a constant is a deploy
to change and leaves no record of which rate applied to which sale.

**A per-seller rate.** Not asked for. The terms table can carry a seller column
later without changing the order or the payment.

## Consequences

- ADR-0009 still holds for everything that is not a network course sale. For
  those, it is superseded by this record.
- A network order and its payment carry the platform leg; every other order has
  a zero leg and is unchanged, by constraint.
- Reconciliation and the refund check read two legs where there is a second,
  and one where there is not.
- Unverified without a live Route account, and written down where the code
  depends on it: that Route accepts two order transfers summing to the amount,
  that `reverse_all` reverses both, and who bears Route's fees per transfer.
- New items: `S2-PAY-15` (the platform's commission invoice and credit notes to
  sellers), `S2-PAY-16` (a platform operator sets the rate, with a second
  approver).

## Addendum, S2-PAY-16: who sets the rate

Built. A platform operator holding A on `network_commission` - a
`role_permission` row in the platform tenant (0114), never the operator role's
name - proposes a rate, GST rate, account and a start later than now and
within a year. A different holder approves it, and only then is a
`network_commission` row written, in the same open-tenant transaction as the
approval and its audit rows (0113, `network_commission_proposal`). A proposal
can be withdrawn, is replaced by a newer one, and lapses after seven days or
once its start passes unapproved; the database refuses a self-approval, an
approval after either lapse, and any rewrite of a decided proposal. The other
holders get an in-app notice, and the platform tenant's own trail records each
act. `GET /v1/platform/network/commission` lists every rate and the latest
proposals; the console has it at `/platform/commission`. A migration is no
longer how a rate is set.

## Addendum, S2-PAY-15: the platform's invoice and credit note

Built. The platform tenant holds `platform_commission_invoice` (a header over
one line per sale), `platform_commission_credit_note` and
`platform_invoice_terms` (the SAC, a row; 998599 until the CA says otherwise),
migration 0116. A capture writes the invoice once the seller's transaction has
committed, and a refund - by the seller, the buyer, AI School or the aggregator
- writes the credit note, reusing the seller's credit-note series helper and
`creditNoteDue` (S2-PAY-17). Both GSTINs, place of supply the seller's state,
CGST+SGST or IGST by place, numbered `PC/…` and `PCN/…` on the platform's
series by 0016's allocator. Each sale is invoiced and credited once (a lock,
and a unique constraint beneath it). A seller or a platform with no GSTIN is
held, not invoiced, and an operator's sweep
(`POST /v1/platform/network/commission/invoices/sweep`) catches up. The seller
reads its own at `GET /v1/finance/commission-invoices`, as data; the PDF waits
for the render service. Per sale; monthly is owner question A15.