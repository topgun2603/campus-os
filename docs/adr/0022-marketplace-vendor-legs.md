# 22. Marketplace orders settle to the vendor, held until shipped, with a commission leg

Date: 2026-10-28 · Status: accepted (schema; checkout is `S4-MKT-03`) ·
`S4-MKT-01` · supersedes [ADR-0009](0009-one-settlement-leg.md) **for
marketplace orders only** · cash and shop collection amended by
[ADR-0031](0031-local-shops-cash-and-collection.md)

## Context

ADR-0009 settles every rupee to the school and says it is "the ADR to
supersede, not edit, when the marketplace arrives". It has arrived. The
handoff is specific about the marketplace's money, in its non-negotiables:

> Marketplace payments land in a nodal account; commission books to platform,
> balance settles to vendor on a cycle. Never vendor-direct.

and in its API list: `POST /marketplace/orders/:id/ship` — "Vendor action;
releases into settlement". The prototype's vendor payouts screen says
"commission is deducted at settlement" and shows "4 orders in escrow"; its
platform screen shows a commission per vendor (7%, 5%, 12%, 9%).

A marketplace order is not the school's sale. The vendor is the supplier of
the uniform or the book; the school only chose to offer it. Settling the
vendor's money to the school, as ADR-0009 would, makes every school a
collection agent for every vendor it lists - a liability on its books and a
payout run it never asked for.

## Decision

**A marketplace order splits in two Route legs, neither resting with the
platform:**

| Leg | To | Amount | When |
| --- | --- | --- | --- |
| Vendor | the vendor's own Route linked account (`vendor.route_account_id`, KYC-approved) | total − platform leg | captured with `on_hold: true`; released when the vendor ships |
| Platform | the platform's own linked account | commission + GST on it | settles on the ordinary cycle |

- **What a seller pays each month is now [ADR-0032](0032-what-a-seller-pays-and-when-a-shop-sees-a-file.md);** the arithmetic of a leg stays here.
- **The commission is ADR-0015's arithmetic**, per vendor rather than per
  network: floored, of the taxable value and never of the GST; GST on it
  rounds half up; the platform leg never exceeds the taxable value; a zero
  commission is no leg. The rate is a KYC detail of the vendor, so changing it
  reopens the vendor and goes back through review by somebody else.
- **The hold is the escrow.** ADR-0009's addendum refused holds because the
  platform would decide when a school is paid. Here the release is the
  vendor's own act (shipping), the hold protects the family until goods are on
  their way, and the platform decides nothing. `store_order.escrow_state` is
  `held` until shipped, `released` after, `settled` when the vendor's bank has
  it, `reversed` on refund - and the database refuses a release before
  shipping.
- **Every term is snapshotted on the order** (vendor account, platform
  account, rates, paise), and the order's money never changes after it is
  placed. Two legs sum to the total, by constraint.
- **The vendor is the supplier on the tax invoice.** The order carries the
  vendor's legal name, GSTIN and state, and the place of supply, at the moment
  of ordering. GST is worked per line.

**Where the rows live.** Vendors, their KYC, SKUs, and which schools a vendor
may sell at are the platform tenant's. A school's catalogue (which SKUs it
offers at which campus) and its parents' orders are the school's. Nothing is
copied between them: what a parent is shown is computed at read time from four
live facts (vendor approved, approved for this school, SKU active, on sale at
the campus), so suspending a vendor removes it from every catalogue at once.
Every cross-tenant read is the API opening a transaction in the tenant that
holds the rows, under that tenant's policy; there is no SECURITY DEFINER.

**What a vendor sees of a buyer (the C6 rule, written down).** A vendor needs
to deliver and to be paid, and nothing else. Its order view is: the lines, a
delivery name, phone, address and PIN code, the school's name, the place of
supply, the totals and its own leg. Not the buyer's account or email, not the
child, not the class, not an unpaid order. The delivery name and phone are the
ones the buyer gives at checkout, not read from the student record.

**The KYC state machine** is `draft → submitted → under_review → approved |
rejected`, `approved → suspended → approved` (reinstated), and
`rejected | suspended → draft` to correct and resubmit; a submission may be
withdrawn to draft. Legal name, GSTIN (carrying the PAN), PAN, bank holder,
IFSC, the account's last four digits and the Route linked account are required
before `approved`. Moves are permission cells on `marketplace_vendors` in the
platform tenant: W submits, withdraws and reopens; A reviews, approves,
rejects, suspends and reinstates. Whoever last entered the KYC details cannot
approve or reinstate on them. Reject, suspend, reinstate and reopen need a
reason. Each move writes `vendor_kyc_event` by trigger and `audit_event` in
the same transaction.

## Consequences

- ADR-0009 still holds for a school's own fees, mandates and course sales;
  ADR-0015 for network course sales. Marketplace orders are this record.
- `S4-MKT-03` builds checkout into this shape: the order and its lines, the
  Route order with two transfers (vendor leg `on_hold`), the capture moving
  the order to `paid`/`held`. `S4-MKT-02` builds the vendor's own writes
  (SKUs, marking shipped, which releases the hold) behind `vendor_portal`.
  *Amended by `S4-MKT-02`:* an order is `accepted` between `paid` and
  `shipped` (0184). Marking it shipped is recorded, but nothing calls Route
  yet: there is no transfer id until `S4-MKT-03` writes one, so `S4-MKT-03`
  lifts the hold for orders that are `shipped`. An approved vendor's bank
  and linked account change only by a second operator's approval of a
  `vendor_bank_change` (S2-PAY-13's rule), never by the vendor alone; orders
  already placed keep the account they named.
- The platform's own linked account for marketplace commission is chosen at
  checkout (`S4-MKT-03`); until it exists, a vendor with a commission above
  zero cannot be sold from, by constraint.
- The handoff's "bundles on the fee statement" (`S4-MKT-03`) posts the order
  to the family's statement as a pass-through line; the money still settles to
  the vendor, not the school.

## Addendum, `S4-MKT-06`: a school is a buyer

A school buys for itself, with a PO number and its GSTIN, for delivery to one of its
campuses. The legs, the hold and the commission are this record's, unchanged; the
vendor's tax invoice is to the school. Four things are new:

- **One payment over several sellers.** A `store_checkout` is what the buyer placed
  and pays once, in one Razorpay order with a held transfer per seller. Each seller's
  part stays a `store_order`, with its own supplier, legs and escrow state, so one
  seller shipping releases only that seller's money.
- **Not on the `payment` table.** `payment` is the school's money, and its settlement
  reconciliation treats every transfer on it as reaching the school. A vendor's money
  must never appear in a school's books. The webhook finds a checkout by the same
  order id, under the same signature and the same check of the amount.
- **Stock is taken when the order is placed, in one transaction with it,** crossing
  into the platform tenant and back, and returns if the buyer cancels. A wrong amount
  moves nothing, and money arriving for a cancelled order is flagged to be returned.
- **A vendor reaches a school through `vendor_buyer_school`** as well as
  `vendor_school`. A school buying for itself needs no approval to sell to its
  parents, and the vendor sees the same C6 minimum, only once the order is paid.

Open: unpaid orders hold their stock until cancelled, because nothing expires them
yet. The quote request is `S4-MKT-12`. Delivery is not priced, so a live order carries
no delivery line. Razorpay's Route behaviour here is proven only against a stand-in
until real keys exist.

## Open, and accepted as for ADR-0015

- **TCS under CGST s.52** is certain here, not merely possible: the platform
  is an e-commerce operator collecting consideration for goods supplied
  through it. 1% of the net taxable value, GSTR-8. It is a third leg on the
  same order - withheld from the vendor's leg - and the order already has the
  seam for it. Owner question A12 with the CA; to be decided before
  `S4-MKT-03` takes a real payment.
- **Income-tax s.194-O** TDS on the vendor's gross sales: same seam.
- Unverified without a live Route account: `on_hold` on order transfers and
  its release by `PATCH /transfers/:id`, and who bears Route's fees per leg.

## Rejected

**ADR-0009's single leg to the school.** Makes the school a collection agent
for vendors it merely listed.

**Vendor-direct (the vendor as merchant of record, the platform invoicing a
fee).** The handoff forbids it in so many words, and it gives the family no
escrow between paying and receiving.

**Copying approved SKUs into each school's tenant.** Simpler reads, and a
suspension would then have to reach into every school and could half-fail;
a stale copy would keep a suspended vendor on sale.
