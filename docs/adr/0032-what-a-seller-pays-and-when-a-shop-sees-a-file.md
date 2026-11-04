# 32. What a seller pays, and when a shop sees a buyer's file

Date: 2026-11-04 · Status: accepted; how the platform fee applies is partly open · amends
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
| Up to and including ₹10,000 | ₹499 subscription plus 18% GST, including a month with no sales |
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

**5. A shop opens a buyer's file only once the buyer has paid for the job** (the owner
confirmed that this is whose payment is meant). So a print job is paid online: the server refuses cash for an order holding one, and the page says why first.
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

**7. The buyer pays a platform fee, about 5% to start; the seller does not.** Owner,
2026-11-04: "platform fee is applicable for the buyers, not the vendors. These should be
dynamic and can be modified from the vendor super admin panel", and then, correcting a
first figure of 1.5%: "it's about 5%, we can change it accordingly." Like the numbers in rule 3, it is a
dated setting, changed there by an operator. It is shown before the buyer pays, and
it is the platform's money, on the platform's leg.

The owner settled how it applies:

- **On every order**, whatever is being bought and however it is paid.
- **On the goods' total including GST, before delivery**, with 18% GST on the fee on
  top, worked per seller and summed. ₹1,000 of goods costs the buyer ₹1,059. A full
  refund returns it. It sits on the checkout and not on any seller's order, so no
  seller's leg or statement changes.
- **On a cash order the shop collects it and pays it to the platform.** The buyer pays
  the whole amount at the door or counter, the screens show it as one total with the fee
  on its own line, and the fee goes on the seller's payable on ADR-0031's ledger, taken
  from the next online settlement or invoiced. It is the buyer's charge passing through
  the shop, not a charge on the seller, and it falls due only when the order is collected
  or delivered: a cash order refused at the door owes nothing. Not passing it on counts
  as an unpaid charge under rule 8. The ₹50,000 cash ceiling applies to the total with the fee.
- **The platform absorbs the payment gateway's charges** out of the fee, which settles for
  the marketplace the question ADR-0022 left open. No gateway charge comes off a seller's leg.

**8. A seller who has not paid is hidden, not cut off.** Owner, 2026-11-04: "Hidden from
the search, and only the already created will be shown to the customers and vendor as
well. They should notice in their panel, ask to pay." While a charge is unpaid the
shop is out of search and takes no new orders. Orders already placed stay visible to the
buyer and the seller and are still fulfilled, and the seller's portal says what is owed
and asks them to pay. A charge goes out on the 1st, is due on the 8th, and an unpaid shop is hidden
from the 16th: a week after its due date (owner, 2026-11-04). The days are settings.

## How the money moves, as `S4-MKT-09` built it

ADR-0022 fixes a commission leg when an order is placed, but under rule 1 the month's
total is not known then. Proposed:

- An order's leg carries 5% only on the part of its taxable value above ₹10,000 for
  that month, worked out under a lock so two orders cannot share the allowance.
- At month end, one charge covers what no leg took: ₹499, or 5% of the first ₹10,000.
  It is taken from the next online settlement or invoiced, on ADR-0031's payable
  ledger, along with commission on cash orders and any correction for refunds.

This keeps most commission in the split, with nothing to chase, and asks a new shop for
nothing before it has sold. Two things in the schema stood in the way, and `S4-MKT-09`
changed both:

- `store_order_commission_arithmetic` (migration 0154) requires `commission_paise` to be
  `taxable_paise × commission_rate_bp / 10000`, so the database refused a leg on part of
  an order. The order now records the base the commission was taken on.
- `vendor.commission_rate_bp` defaulted to 0. A new seller now starts at 500. A seller
  already approved keeps its rate, which is what commission is worked at; only the
  threshold and subscription are the settings.

## Open, and not settled by this record

- **CA, with ADR-0031's questions:** whether a small shop with no GST registration can
  sell through the marketplace, and what the platform must then collect. It decides
  which shops can join.
- **CA, on the fee in cash:** the shop takes the platform's fee in hand, so who invoices
  the buyer for it, and how the platform's GST is accounted for when the money reaches it
  later. No real cash order until answered, as ADR-0031 already holds.
- **Cashfree.** Razorpay stays for now, so ADR-0007 stands. Nothing here depends on which.

## Rejected

**Subscription stays, with commission only above ₹10,000.** Recommended to the owner
and declined: B is simpler to explain, and concessions cover the hard cases.

**A limit per order.** One ₹12,000 order becomes two of ₹6,000.

**Letting a shop see a file before payment, so that cash works.** A buyer's document
would reach a shop on a promise to pay, which is the thing the owner ruled out.
