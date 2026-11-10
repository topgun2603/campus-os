# 20. The learning marketplace: its own site, independent creators, a 30% cut, and minors who never pay

Date: 2026-10-28 · Status: accepted, sections 4, 5 and 7 amended 2026-10-28
(META-73) · Item: META-72 · Decided by: the owner (2026-10-28) · extends [ADR-0014](0014-network-catalogue.md),
[ADR-0015](0015-platform-commission-leg.md) and
[ADR-0018](0018-consent-for-childrens-data.md)

## Context

The open learning tenant (`S3-DAT-06`, `S3-API-09`), the network catalogue
(ADR-0014) and the commission leg (ADR-0015) let an open learner buy a
**school's** course in the learning app. Three things were missing:

- a public website for the catalogue - the learning app is Android only;
- a way for a teacher with **no school** to sell;
- a way for a learner **under 18** to get past the app's "ask a parent to sign
  up first" screen (`S3-MOB-20`, `S3-MOB-21`), which loses most of the people
  the product is for.

The owner decided the following on 2026-10-28. The rejected options are
recorded so they are not re-argued.

## Decision

### 1. A public marketplace site on its own domain, as a new Next.js app

A Udemy-like site with its own look: the learning app's brand (`brand.learn` in
`packages/tokens`: leaf green `#0F7A47`, sunflower call to action `#FFC83D`,
the mint paper and the six cover palettes), not the school product's. It lives
on a **different domain** from the school product. The name is not chosen, so
the host is configuration (`MARKETPLACE_ORIGIN`), read by the site, by the API
when it writes a link into an SMS or e-mail, and by the
CSP. No code compares against a literal host.

It is a **new app, `apps/learn`**, not a second host inside `apps/sites`:

- `apps/sites` is a per-school, mostly static, signed-out site whose whole
  routing model is `proxy.ts` turning a school subdomain into `/s/<slug>`. The
  marketplace is signed in, has checkout, a video player and a creator studio.
  Folding it in would put a second product's routing into the file whose job is
  to make sure a crafted Host header reaches nothing unintended.
- Different domain means different cookies, CSP, analytics consent and release
  cadence anyway. A separate deployment keeps a marketplace outage or rollback
  from touching every school's admissions page.
- The cost - a second Next.js app - is small: tokens, the API client and the
  Framer Motion conventions are packages already.

**Sign-in on the web.** ADR-0004 keeps tokens out of cookies for the apps, and
the API has no CORS. The marketplace therefore talks to the API **from its own
server** (Next route handlers as a backend-for-frontend), the same way the
school sites' enquiry form does. The refresh token sits in an `HttpOnly`,
`Secure`, `SameSite=Lax` cookie on the marketplace host only; the access token
never reaches browser JavaScript. Phone OTP is the only way in, as everywhere
else.

### 2. Any teacher can sell, with no school: one creator tenant per creator

A creator signs up with a phone OTP and gets a **tenant of kind `creator`**,
with a creator preset on `role_grant` that holds course authoring, the
listing and the creator's own sales and payouts. The existing course authoring,
lesson video, network submission, order, invoice and settlement code then serves
the creator unchanged, because ADR-0014's rule - **the seller's tenant keeps the
sale** - already holds for any tenant. A teacher who also works at a school
keeps the two apart: the school membership and the creator tenant are two
memberships of one phone, switched like any other.

Courses still pass the platform's review (`S3-WEB-14`), in the same queue, with
the seller kind shown.

### 3. The platform takes a commission on a creator's sale: 30% by default, and dynamic

ADR-0015's commission leg, unchanged in mechanism: commission on the taxable
value, its own GST, a second Route leg to the platform's linked account,
`reverse_all` on refund. What changes is **which rate applies**. The owner
decided (2026-10-28, second message) that the rate is not a constant:

- a platform operator sets a **default rate for creators, starting at 30%**
  (3000 bp), in the platform console;
- and may override it **per course**, **per creator**, and optionally **per
  category** or for a **promo period**;
- every rate has an `effective_from` and an optional `effective_to`;
- precedence: **course > creator > category > default**; among rows of the same
  scope, the one in force with the latest `effective_from` wins;
- every change is audited;
- the rate (and the rule that produced it) is **snapshotted on the sale at
  purchase**, so a later change never alters a past sale, its refund or its
  commission invoice;
- the creator sees their current rate, per course, in the studio.

**This extends the existing table rather than adding one.** `network_commission`
(migration 0100, `S2-PAY-14`) is already insert-only terms with
`effective_from`, a GST rate, the platform's account and a 0-50% cap, read by
the checkout and snapshotted on `course_order.commission_*`.
`network_commission_proposal` (0113, `S2-PAY-16`) is already the two-operator
proposal flow that writes it. The extension adds to both: `seller_kind`
(`school` | `creator`), `scope` (`default` | `category` | `creator` | `course`),
`scope_ref` (the category, creator tenant or course; null for a default),
`effective_to`, and a `label` for a promo. The uniqueness becomes
one row per (seller kind, scope, ref, moment), a check refuses
`effective_to <= effective_from`, and a pure resolver beside `sale-split.ts`
picks the rule. The order also records `commission_rule_id` and its scope.
Rows stay insert-only: ending an override early is a new row, never an update.
Every rule, override included, goes through the same proposal and second
approver as today; the creator default of 30% is the first such proposal, not
a migration seed, so the "a rate above zero names an account" constraint still
holds. School terms (seller kind `school`, today 0%) are untouched.

**Money through escrow.** Funds never rest with the platform: the aggregator
splits at capture and settles each leg. So a creator **cannot put a course on
sale until KYC is complete**: PAN, a bank account, and an active Razorpay Route
linked account in the creator's own name. Bank details live at Route; we keep
the PAN masked, the account's last four digits and IFSC, the linked account id
and its state.

**Amended 2026-11-10.** The owner, on finding a deployment without Razorpay
keys could not keep a creator's KYC at all: *"we should keep the details
locally in our servers"*. The whole PAN, account number, email and address are
now kept as well, sealed with AES-256-GCM under `KYC_SEAL_KEY` (in the secrets
manager, never the database) and bound to the creator's tenant (migration
0275). Screens still show only the masked facts. A deployment with no keys
records the submission and says Route is not configured; once keys exist the
creator or a reviewer sends the kept details to Route without retyping them.
The platform reviewers who decide (A on `creator_kyc`) can read the whole
details, and every reading is audited in the creator's trail and the
platform's. The trade, accepted: a breach of the database and the key
together now exposes these details, where before only Route held them. A KYC state machine (`draft` -> `submitted` -> `active` |
`needs_info` | `rejected`, plus `suspended`) gates the listing and every
checkout, like ADR-0014's C4 check for schools.

A creator without a GSTIN is allowed while their turnover is below the
registration threshold (the default; open with the CA, owner questions). Their
learner gets a bill of supply with no GST.

### 4. Only adults sign up; a parent adds their children

**Amended 2026-10-28 (META-73).** The owner reversed the first version of this
section the same day, in their words: *"always parent only signup for
children"*. The first version (a 13-17 year old signs up with a parent's phone
and waits, browse only, for the parent's OTP consent) shipped as `S4-API-15`
(PR #186, migrations 0164-0165) and is now a rejected option below; `S4-API-23`
removes it with a forward migration.

ADR-0018 left open learners to be settled separately. Settled here:

- **A child never signs up and has no sign-up path**, at any age. Only adults
  sign up: parents, adult learners and teachers (creators, section 2).
- The sign-up form, in the learning app and on the marketplace, asks **no age
  question**. It carries one required confirmation, "I am 18 or older; parents
  add their children after signing up", and the API refuses a sign-up without
  it. The confirmation is recorded with its text version in the sign-up's audit
  event.
- **A parent adds their children inside their own account**, with consent, as
  the family flow already does (`S3-API-10`, `S3-MOB-21`). The platform is the
  data fiduciary (ADR-0018 point 4) and the consenting adult is the account
  holder, so the parent's own signed-in act is the consent (DPDP s.9); no
  consent request, SMS link or browse-only waiting state is needed.
- The child learns **under the parent's account**, through the learner switch.
  Adults hold the `open_adult` preset on `role_grant`; there is no minor preset.

This replaces the learning app's 18+ gate with a confirmation, not with a
child's sign-up.

### 5. A child never pays and never asks

Consistent with `S3-API-20` (only a guardian or staff starts a purchase) and
with a minor being unable to contract (Indian Contract Act s.11). **The parent
buys a course for the child** from the parent's own account, through the
ordinary checkout, and the entitlement lands on the child's profile; the child
then learns it through the learner switch. **There is no "ask a parent to buy"
request** (amended 2026-10-28, META-73: the child has no account of their own to
ask from). Adults - parents, 18+ learners and teachers - buy for themselves and
for the children they added.

### 6. The platform team's view is the platform console

Review queues (courses and creators), creator KYC, sales, GMV, commission,
revenue, signups, top courses, completion, refunds, flagged content and payouts
go into the **existing platform area of the console** (`S4-PLT-01`,
`S4-PLT-05`'s rail), each on its own permission cell, every action audited. No
new admin app.

Analytics read **copies in the open tenant**, never another tenant's rows:
ADR-0014's checkout already writes the buyer's purchase there, and it now also
records the sale's amount, commission and refund state, so platform totals need
no cross-tenant policy and no new `SECURITY DEFINER` function.

### 7. The learning app follows

The age screen goes, replaced by section 4's 18+ confirmation and a pointer
to "add your child" after sign-up. Every learn screen must hold at
320 dp width and a 2.0 text scale with no overlap. The floating pill tab bar is
replaced with a new bottom navigation of the app's own.

## Rejected

- **A second host inside `apps/sites`.** One deployment fewer, and the rest is
  section 1's list: a signed-in commerce product in the file built to keep
  routing narrow, shared cookies and CSP across two brands, shared outages.
- **Creators' courses and sales in the open tenant**, with a `creator_id`
  column. One tenant for every creator would leave creator A's drafts, sales
  and payouts separated from creator B's only by an application filter. Row
  level security is the floor, and the floor would have a hole the size of the
  marketplace. It would also make the platform the seller of record.
- **The platform as merchant of record for creators**, paying them later. The
  money would rest with the platform between sale and payout, which the escrow
  rule forbids, and the platform would owe GST on every course.
- **Let creators sell before KYC and hold their leg.** Route can hold a
  transfer, but the money would then sit on the platform's books in the
  creator's name. Selling waits for KYC instead.
- **A flat 30% for every seller.** Schools have their own terms under ADR-0015
  (0% today); the owner's 30% is for independent creators.
- **A hard-coded 30%, or a constant in config.** The owner wants the rate set
  and overridden in the console; a constant is a deploy per change and has no
  history.
- **A new commission-rules table beside `network_commission`.** Two tables of
  terms would mean two places the checkout reads and two histories to
  reconcile. The existing table already has the insert-only history, the
  account constraint and the two-approver flow; it gains a scope instead.
- **Updating a rule's rate in place.** The question "what rate applied to this
  sale" would lose its single answer; the snapshot on the order would be the
  only record, and the console's history would lie.
- **Under-18s sign up themselves and a parent consents by OTP** (this ADR's
  first section 4, built as `S4-API-15`, reversed by the owner on 2026-10-28,
  META-73). A 13-17 year old gave a parent's phone, waited browse-only
  (`open_minor_pending`) until the parent approved by SMS code, and was deleted
  after 7 days unanswered. Rejected because: the owner wants children's
  accounts to exist only inside a parent's account ("always parent only
  signup for children"); a child-started flow collects a child's phone, name
  and year of birth before any consent exists, which the parent-first flow
  never does; and it needs a public consent page, SMS rate limits, a purge
  sweep and withdrawal states that the family flow makes unnecessary. It also
  forced "ask a parent to buy", which the parent buying directly replaces.
- **"Ask a parent to buy"** (`S4-API-16`, `S4-MOB-04`, part of `S4-PUB-03`):
  a child's purchase request paid by the parent through a link. Dropped with
  the flow above; the parent buys from their own account.
- **An age question (year of birth) on the sign-up form.** It only existed to
  route children into the flow above. With children never signing up, a
  single 18+ confirmation is enough and collects no date of birth.
- **Consent by link alone.** A forwarded SMS would let the child approve
  themselves. (Moot since META-73: there is no child-started consent.)
- **Let a consented minor pay with their own UPI.** A minor cannot contract,
  and a refund dispute against a child's purchase has no counterparty.
- **A separate admin app.** The platform console already has the rail, the
  permission model and the audit trail.
- **A cross-tenant reporting role for analytics.** ADR-0014 refused a policy
  that reads another tenant's rows; copies in the open tenant are enough.

## Consequences

- Twenty migration numbers, `0156`-`0175`, are reserved for this work; each
  item's notes say which are its own.
- The CA questions grow: GST on the commission charged to an unregistered
  creator, TCS s.52 and TDS s.194-O on creator sales (ADR-0015 already accepts
  the risk for schools), and the bill of supply for an unregistered creator.
- Marketplace name and domain, payout schedule, minimum price, refund window
  for creator courses are owner questions, each with the default the build
  follows (`owner-questions.md`, section J). The consent expiry, the minimum
  self-sign-up age and the purchase-request questions were settled by the
  META-73 amendment: there is no child sign-up and no child request.
- META-73 parks `S4-API-16` and `S4-MOB-04` for good, re-scopes `S4-MOB-03`,
  `S4-PUB-02` and `S4-PUB-03` to adults-only sign-up and parent-bought
  courses, and registers `S4-API-23` to remove what `S4-API-15` built for a
  child's own sign-up (forward migration; 0164 and 0165 are not edited).

## Addendum, S4-PAY-04: a creator's course sells

Built. ADR-0014's checkout serves a creator seller unchanged: the order and
payment in the creator's tenant, the learner's record in the open tenant, one
Route leg to the creator's own linked account and the commission on its own
(0100's terms until `S4-PAY-02` adds scopes), `reverse_all` on refund.

- **The seller check's creator branch** (`payments/creator-seller.ts`): KYC
  active, and a GSTIN or the below-threshold declaration. A creator records
  either at `PUT /v1/creator/gst` (their `creator_profile` cell). The GSTIN is
  the creator tenant's own `tenant.gstin`, so 0054's `app_campus_gst` reads it
  as it reads a school's; it must be in the state they supply from. The
  declaration is stamped with its text version on `creator_profile` (0161).
  An unregistered creator cannot charge GST: a course priced with a rate is
  refused at submission, approval and checkout.
- **The bill of supply.** An unregistered sale is `supplier_unregistered` on
  the order, fixed at opening: no GST, no supplier GSTIN, numbered from the
  creator's own `bill_of_supply` series (prefix `BOS`), which the first sale of
  a financial year opens. A registered creator's sale is a tax invoice on an
  `INV` series under their GSTIN. 0161's trigger refuses a bill of supply
  outside a creator tenant, a sale numbered from the wrong kind of series, and,
  beneath the API, a creator's order with neither a GSTIN nor the declaration. Refunding a bill of supply issues no credit note (0118).
- **KYC lapsing mid-checkout.** Before the order opens, the checkout and 0160
  refuse. While the aggregator makes the order, `placeOrder` re-reads the KYC
  under `FOR SHARE`; if it lapsed, the order is never handed out and the sale
  closes failed, so nothing can be paid. After the order is handed out, a
  capture is kept - the money is the learner's and its transfer already names
  the creator's account - and audited as
  `course_order.paid_while_creator_kyc_lapsed` for a person to decide.

Not done: the platform's commission invoice to an unregistered creator is held
like any seller without a GSTIN (the CA question above); the learner's own
purchase record does not yet say which document they hold.
