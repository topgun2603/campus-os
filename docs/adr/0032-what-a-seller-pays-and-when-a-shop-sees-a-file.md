# 32. What a seller pays, and when a shop sees a buyer's file

Date: 2026-11-04 · Status: accepted; the platform fee is open · amends
[ADR-0022](0022-marketplace-vendor-legs.md) and
[ADR-0031](0031-local-shops-cash-and-collection.md)

## Context

The owner, 2026-11-04:

> "Vendors will pay subscription if it's small shops. For sales more than 10k we
> will ask for commission."

Offered two ways to treat a shop crossing ₹10,000, the owner chose the second,
commission on everything with no subscription, and set the numbers:

> "We will do concession, if needed, so use B. Do 499, 5% commission. We should allow
> the shops to see the content after paying, we can take platform fee. Then we should
> manage correctly for xerox shop: one sided printing, colour printing, upload PDFs,
> specify pages, upload images and specify the size."

ADR-0022 charges every vendor one commission rate on every sale. ADR-0031 lets a shop
take cash for anything, and says only that a file is private until collected.

## Decision

**1. A seller pays by what it sold in the calendar month.**

| Taxable sales in the month | The seller pays |
| --- | --- |
| Up to and including ₹10,000 | ₹499 subscription, including a month with no sales |
| Above ₹10,000 | 5% commission on all of the month's sales, and no subscription |

The two meet: 5% of ₹10,000 is ₹500, so crossing the line costs about a rupee. No
shop has a reason to stop selling at the line or to take the next order off the
platform. That holds only while the numbers stay near that ratio, so changing one
means looking at the other.

**2. What counts.** Taxable value, as ADR-0022 reckons commission, never the GST.
Refunded sales come out. Cash orders placed here count, since the platform has a
record of them. Walk-in sales the platform never sees do not.

**3. The numbers are settings, not code.** Subscription, threshold and default rate
are rows an operator changes from a date. `vendor.commission_rate_bp` stays per
seller and goes through review as ADR-0022 says, defaulting to 500 basis points.

**4. A concession is an operator's decision, per seller, with an end date.** A lower
rate, or the subscription waived for some months: a row with a reason, audited. Rate
changes keep ADR-0022's second reviewer.

**5. A shop opens a buyer's file only once the job is paid.** So a print job is paid
online: the server refuses cash for an order holding one, and the page says why first.
This narrows ADR-0031's "every seller offers cash": cash remains for goods, whose
seller risks nothing by waiting, but a shop cannot print from a file it cannot open,
and printing unpaid is the shop's loss if the buyer never comes. One order has one
payment, so a notebook in the same order as a print job is paid online too.

**6. A print job is a document or a picture.**

- A document names its pages (`1-5, 8`), one side or both, colour or black and white,
  paper and binding. The server prices the pages named and refuses a count that does
  not match them, or a page past the end of the file.
- A picture has a size, one off the list or the buyer's own from 2 cm up to A3, and is
  charged as the next listed size that holds it. It has a colour, a paper and a fit.
- A shop's rate card says what it cannot do: no colour, or no photo paper. Such a job
  is refused there, never quietly printed some other way.
- The browser reads a PDF with `pdfjs-dist`, so pages are counted and shown without the
  file leaving the device. `S4-MKT-08` still has to check the count on the server: the
  browser's count is a convenience, not evidence.

## How the money moves: the proposal for `S4-MKT-09`

ADR-0022 fixes a commission leg when an order is placed, but under rule 1 the month's
total is not known then. Proposed:

- An order's leg carries 5% only on the part of its taxable value above ₹10,000 for
  that month, worked out under a lock so two orders cannot share the allowance.
- At month end, one charge covers what no leg took: ₹499, or 5% of the first ₹10,000.
  It is taken from the next online settlement or invoiced, on ADR-0031's payable
  ledger, along with commission on cash orders and any correction for refunds.

This keeps most commission in the split, with nothing to chase, and asks a new shop for
nothing before it has sold. Two things in the schema stand in the way, and `S4-MKT-09`
changes both:

- `store_order_commission_arithmetic` (migration 0154) requires `commission_paise` to be
  `taxable_paise × commission_rate_bp / 10000`, so the database refuses a leg on part of
  an order. The order has to record the base the commission was taken on.
- `vendor.commission_rate_bp` defaults to 0, not the 500 of rule 3. Until this ships,
  orders carry the seller's own rate on their whole taxable value, as ADR-0022 says, and
  a seller with no rate set pays nothing.

## Open, and not settled by this record

- **The platform fee.** The owner said "we can take platform fee" without an amount or
  a payer. Read here as a charge on a print job on top of rule 1, so nothing charges it
  yet. It needs the amount, who pays it, and whether it replaces commission on that job.
- **Whether "after paying" means the buyer.** Read here as the buyer paying for the job.
  It could also mean a shop whose own subscription is unpaid cannot open files, which
  would be a further check, not a replacement.
- **GST on the ₹499.** Taken as ₹499 plus 18%, as commission carries GST under ADR-0022.
  To confirm.
- **CA, with ADR-0031's questions:** whether a small shop with no GST registration can
  sell through the marketplace, and what the platform must then collect. It decides
  which shops can join.
- **An unpaid subscription.** What happens to the shop's listing is `S4-MKT-09`'s to
  propose, and the owner's to decide.
- **Cashfree.** Razorpay stays for now, so ADR-0007 stands. Nothing here depends on which.

## Rejected

**Subscription stays, with commission only above ₹10,000.** Recommended to the owner
and declined: B is simpler to explain, and concessions cover the hard cases.

**A limit per order.** One ₹12,000 order becomes two of ₹6,000.

**Letting a shop see a file before payment, so that cash works.** A buyer's document
would reach a shop on a promise to pay, which is the thing the owner ruled out.
