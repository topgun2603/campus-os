# 31. Local shops, cash on delivery and collecting from the shop

Date: 2026-11-04 · Status: accepted for the storefront (`S4-PUB-32`); the API is
`S4-MKT-07`, with tax points open for the CA · amends
[ADR-0022](0022-marketplace-vendor-legs.md) and
[ADR-0026](0026-five-products-sold-alone-or-bundled.md)

## Context

The owner, 2026-11-04:

> "Redesign the marketplace with an intent of buyer focus. It should be user
> friendly and offering to buying, like Amazon or Flipkart or Meesho. Then include
> xerox shops, I will connect local shops related to school products as listed
> sellers, and each seller should have all the features including COD and come to
> store and collect it. So a search for location should be there, getting the
> location and mapping the stores in km as well."

Three things here do not fit the decisions on record:

- ADR-0022 says money never goes vendor-direct, quoting the handoff, and that the
  hold protects the buyer. Cash handed to a seller is vendor-direct by definition.
- ADR-0022 knew two buyers: a school, and a parent through the school. A xerox shop
  round the corner serves anyone who walks past.
- Sellers were workshops that ship. A shop has a place, hours and a counter.

## Decision

**1. Every seller offers delivery, collection and cash on delivery.** (A print job is paid
online: [ADR-0032](0032-what-a-seller-pays-and-when-a-shop-sees-a-file.md). So is anything
collected: rule 3.) These are rows on the
seller (`services`), all on by default, so a seller can later switch one off without
a code change. Nothing in the code branches on what kind of seller it is.

**2. Cash goes straight to the seller; the platform never touches it.** This keeps
the non-negotiable as written, "funds never rest with the platform", and narrows
ADR-0022's "never vendor-direct" to online payments. An online payment still takes
ADR-0022's two legs and its hold. For a cash part:

- `escrow_state` is `cash`. No page may say the money is held, because it is not.
- The buyer has no escrow protection, and the checkout says who is paid and when.
- **Cash stops at ₹50,000 per seller per order.** Income-tax s.269ST bars receiving
  ₹2 lakh or more in cash for a transaction, so the ceiling sits well under it, and
  it limits what an unprotected buyer can lose. The server enforces it; the page only
  warns first.
- **The commission is not collected at the time of sale**, since no Route order
  exists to split. It accrues on the seller as a payable, and is taken from their next
  online settlement or invoiced monthly. `S4-MKT-07` builds that ledger.

**3. Collecting from the shop is a fulfilment, not a payment.** A part is
`delivery` or `pickup`. **A pick-up is paid online first**, and a basket with one in it
cannot be paid in cash. The owner, 2026-11-05: "don't give cash pickups because people
will don't go if it print first and pay later... if they are going to collect later they
have to pay first". A pick-up has no delivery charge. It carries a six-digit code the
buyer shows at the counter; the shop enters it to hand over. That entry is what releases
the hold, as marking shipped does for a delivery. Its steps are paid, accepted, ready to
collect, collected.

**4. Anyone with a verified phone can buy.** A third buyer, `shopper`, beside the
school and the parent, with no school and no child. A school's parent still sees
only their school's store. Children do not sign up here, as on the LMS. A vendor
sees the same C6 minimum of a shopper as of a parent. A shopper is an account in the open
tenant, on its sign-up. Shoppers share that tenant, so row level security does not keep
them apart: the API checks whose order it is on every read and write.

**5. A product can have several offers.** The maker's, and each shop's own price and
stock. The same notebook from two shops is two lines, two parcels, two invoices. The
server prices each line from the seller named on it and refuses a seller who does
not keep the product.

**6. Xerox is a service with a rate card, not a product.** A shop's rates are GST
inclusive, as at its counter, and the server prices a job from them (SAC 998912, 18%).
A file is a buyer's private document, so `S4-MKT-08` keeps it in storage only the
shop's job can read, and deletes it within seven days of collection. Each read goes
through the API, on a paid order of that shop's, rather than a short-lived link, because
a link outlives the check. A buyer sends a PDF or a picture: the server reads a PDF's
pages itself, and a Word file is saved as a PDF first.

**7. Location.** Distance is haversine, as ADR-0019 chose for transport, and is shown
as "km away", never "by road". The browser asks only when the buyer taps the button.
The location lives in one HttpOnly cookie on the market's host, rounded to about 100
metres, is sent with a read to work out distances, and is never written to an account
or to `audit_event`. Places are looked up in our own list, so what a buyer types goes
to no vendor. The map is Leaflet on OpenStreetMap, with no key.

## Open, and not settled by this record

- **CA, with A12:** whether TCS under CGST s.52 and TDS under s.194-O apply to cash
  a seller collects directly, and how commission on cash is invoiced. No real cash
  order until answered: the API refuses cash until `MARKET_CASH_ENABLED=1`.
- **Map tiles:** OpenStreetMap's public tile server is for light use, and its policy
  bars heavy production traffic. Before launch, choose a paid tile host. Leaflet does
  not change.
- **Orders that never finish (`S4-MKT-17`).** An unpaid checkout goes after 30 minutes,
  counted from when its payment last opened. A cash order no shop takes on goes after 48
  hours. Each is a setting, is audited, and puts the stock back. An order paid online is never let go by
  the clock, because money was taken and undoing it is a refund, which is a person's to
  make. A pick-up paid online and not collected within 7 days of being ready goes to a
  person's queue (`S4-MKT-22`, also a setting): the buyer can still collect until that person
  decides. The refund reverses this order's share of each transfer and refunds that amount,
  because one payment can cover several sellers and `reverse_all` cannot say whose money to
  take. Refunding any other paid order is not built. A limit on a phone with repeated refusals is `S4-MKT-20`, for when cash opens.
- **The full PIN list:** the storefront ships about forty localities. `S4-MKT-07`
  loads India Post's directory.

## Rejected

**Collecting cash and remitting it through the platform.** The platform would hold
the money, which the non-negotiable forbids, and be a collection agent besides.

**Cash at the counter (`S4-MKT-21`).** This record first allowed it. The owner took it out
before cash opened: the shop does the work first, and is left with it when the buyer does
not come.

**Cash only from local shops.** The owner said every seller, and a rule on seller
kind would be the first `if` of its sort in this codebase.

**A geocoding and maps vendor (Google Maps) for search and distances.** It sends
what a buyer types and where they are to a third party on every keystroke, and bills
for it, to give a slightly better answer than a PIN directory does. Directions do open
in the buyer's own maps app, at their tap.

**PostGIS.** ADR-0019 already weighed it; shops per city are few enough for haversine.

**Asking for location on page load.** A permission prompt before a buyer knows why
gets refused, and in most browsers a refusal is hard to undo.
