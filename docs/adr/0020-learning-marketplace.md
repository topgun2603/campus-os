# 20. The learning marketplace: its own site, independent creators, a 30% cut, and minors who never pay

Date: 2026-10-28 · Status: accepted · Item: META-72 · Decided by: the owner
(2026-10-28) · extends [ADR-0014](0014-network-catalogue.md),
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
when it writes a link into an SMS (consent, "ask a parent to buy"), and by the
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
and its state. A KYC state machine (`draft` -> `submitted` -> `active` |
`needs_info` | `rejected`, plus `suspended`) gates the listing and every
checkout, like ADR-0014's C4 check for schools.

A creator without a GSTIN is allowed while their turnover is below the
registration threshold (the default; open with the CA, owner questions). Their
learner gets a bill of supply with no GST.

### 4. Under-18 learners sign up themselves; a parent consents

ADR-0018 left open learners to be settled separately. Settled here:

- A learner aged **13 to 17** signs up with their own phone and gives a
  parent's phone. The platform is the data fiduciary (ADR-0018 point 4) and
  collects **verifiable parental consent** (DPDP s.9): the parent receives an
  SMS with a one-time code and a link to the consent page on the marketplace
  host; approving needs the code, so the link alone is not proof.
- Until the parent approves, the account is **browse only**: no purchase, no
  discussion, no progress kept, and nothing stored beyond what the consent
  request needs (first name, year of birth, the learner's phone, the parent's
  phone). An unapproved request expires and its data is deleted.
- Browse-only is a **preset on `role_grant`** (`open_minor_pending`), swapped
  for `open_minor` on approval and back on withdrawal - never an age check in a
  controller.
- **Under 13 cannot self-sign-up** (owner D42's 13): a parent adds that child
  from their own account, as `S3-API-09` already allows.

This replaces the learning app's 18+ gate.

### 5. A learner under 18 never pays

Owner decision, the same day, consistent with `S3-API-20` (only a guardian or
staff starts a purchase) and with a minor being unable to contract (Indian
Contract Act s.11). For an under-18 learner the **Buy** button is **Ask a parent
to buy**. That creates a purchase request and sends the consenting parent a link
by SMS (WhatsApp once a provider is contracted), or a notification in the
parent's learning app account if they have one. The link opens the course with
the child pre-selected; the parent signs in by OTP, pays through the ordinary
checkout, and the entitlement lands on the child's profile. The open-minor
preset has no purchase cell. Adults - 18+ learners and teachers - buy for
themselves.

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

The 18+ gate goes, replaced by section 4 and 5. Every learn screen must hold at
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
- **Keep "ask a parent to sign up first".** It sends a 15-year-old away at the
  first screen. The parent's consent is still required; only the order of who
  starts changes.
- **Consent by link alone.** A forwarded SMS would let the child approve
  themselves. The OTP to the parent's phone is the verification.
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
  for creator courses, the consent expiry and whether a school parent's app
  shows a purchase request are owner questions, each with the default the build
  follows (`owner-questions.md`, section J).
