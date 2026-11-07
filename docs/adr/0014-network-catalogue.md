# 14. The network catalogue: the seller's tenant keeps the sale, the open tenant keeps the buyer

Date: 2026-10-27 · Status: accepted · `S3-API-16` · owner decisions C1–C9 of
2026-10-27

## Context

An open learner (S3-API-09) lives in the open learning tenant (0042). Every
course belongs to a school's tenant, row level security shows each tenant only
its own rows, and the open tenant has no modules, so an open learner could see
no course and buy none. S3-API-11 made a course sale a row in the course's own
tenant, keyed to that tenant's users and pupils, and an open learner is neither.

The design note for this item (`campus-os-notes/S3-API-16-design.md`) set out
three shapes. The owner chose on 2026-10-27:

- **C1, C2** — schools and the platform sell, from day one, without waiting for
  the chartered accountant's view.
- **C3** — the platform takes a commission. That is `S2-PAY-14`, not this.
- **C4** — a seller must be GST-registered, KYC-verified, with a payout account
  and an invoice series.
- **C5** — our team reviews every course before it is listed, and again when
  its lessons change.
- **C6** — the seller learns nothing that identifies a buyer.
- **C7** — a full refund within 7 days if under 20% has been watched; the
  platform decides disputes.
- **C8** — buyers keep access if the seller leaves.
- **C9** — open learners do not join course discussions at launch.

## Decision

**The design note's option A: the seller sells, the platform is the shop
window.**

### Where each row lives

| Row | Tenant | Why |
| --- | --- | --- |
| Catalogue entry (`network_catalogue_entry`) | open | What a learner browses. A copy, written by us at approval. |
| Review queue (`network_review`) | open | Ours; see below for why not the platform tenant. |
| Buyer alias (`network_buyer_alias`) | open | The only place a buyer's number meets their account. |
| Buyer's purchase record (`network_purchase`) | open | "My courses", the refund terms, kept if the seller leaves. |
| Order and tax invoice (`course_order`, kind `network`) | seller | The seller's supply on the seller's series. |
| Payment (`payment`) | seller | Settles to the seller's linked account, one leg (ADR-0009). |
| Authoritative entitlement (`course_entitlement`) | seller | Held by the buyer's number, next to the content it unlocks. |

Every one of these is an ordinary tenant-scoped row under
`tenant_id = app_current_tenant_id()`. The S3-API-11 capture webhook, invoice
numbering and settlement matching run on the seller's rows unchanged: the
webhook finds the tenant from the payment (`app_resolve_payment`), as it does
for every sale.

### The supplier on the invoice is the seller

The school (or the platform's own seller tenant) is the supplier: its campus
GSTIN, its taxable invoice series, the buyer's declared state as the place of
supply or else the campus's (ADR-0012). The platform is not the merchant of
record. Whether the platform is an "e-commerce operator" that must collect TCS
under section 52, and whether section 194-O TDS applies, are open with the CA
(ADR-0012's list, and the design note's tax box). If either applies it is a
withholding leg at settlement, which is the same seam as the commission below.

**The platform sells through a seller tenant of its own** (C1), onboarded like
any school - GSTIN, linked account, invoice series - so the same code serves
it. Nothing in this item sells from the platform tenant or the open tenant.

### The cross-tenant read is a copy, not a policy

0034 and 0042 refused a policy that lets one tenant read another's rows, and
this keeps the refusal: **no policy added here matches a row of another
tenant, and no new `SECURITY DEFINER` function is added.** Instead:

1. **Reads are of copies.** At approval, the API writes a catalogue entry into
   the open tenant: title, summary, class and subject as words, lesson count,
   seat price, GST rate, seller's name, and the seller's ids for the API's own
   use. An open learner reads it through ordinary RLS.
2. **Writes cross one tenant per transaction.** A checkout is three short
   transactions - the alias in the open tenant, the order and payment in the
   seller's, the buyer's record in the open tenant - each scoped to exactly one
   tenant by `withTenant`. The seller's tenant id is taken **only from a
   catalogue entry we wrote**, never from the client. This is the pattern the
   payment webhook and S3-API-10's links already use.
3. **Audited where the change is.** Each transaction writes `audit_event` in
   its own tenant, through `mutateAsTenant`, so the seller's trail records a
   sale to "an open learner" and the open tenant's records who bought.
4. **The floor under the API.** A trigger in the seller's tenant refuses a
   `network` order for a listing that is not approved, not on sale, or not
   published (0095). A constraint refuses a network order or entitlement that
   names any user, pupil or room of the seller's (0095).

The buyer's record follows the seller's order by reconciliation: when the
learner reads their purchases, a pending record is checked against the seller's
order and moved to paid, failed or refunded. That is replay-safe by
construction - it reads the truth and writes it - and needs no outbox and no
change to the webhook.

### C6: what the seller knows

A network order and its entitlement name the buyer by `network_buyer_ref`, an
opaque number, and carry the buyer's state code for the place of supply.
Nothing else: `buyer_user_id`, `for_student_id` and the rooms are null by
constraint, and the seller-side audit actor is "Open learner" with no name.
The number is **one per learner per seller**, so two sellers cannot match
their buyer lists. Which child a purchase is for stays in the open tenant.

### C4: who may sell

Checked when a course is submitted to the network and again at every checkout:

- **GST registration** — the campus has a GSTIN under ADR-0012's rule
  (`app_campus_gst`), whatever the course's rate.
- **KYC and a payout account** — the school's Route linked account is
  `active`. The aggregator activates a linked account only after its KYC, so
  this one fact is both; a `pending` account is one whose KYC is not done.
- **An invoice series** — a taxable series for the campus this financial year.

### C5: the platform review flow

1. A school administrator (A on `smart_lms`, the same cell that prices a
   course) submits a listed course to the network. Prerequisites are checked;
   the listing moves to `pending` in the school's tenant, and a review row is
   written in the open tenant. A resubmission supersedes the open row.
2. A platform operator (the platform tenant's `platform_operator`, as for
   support sessions) reads the queue and approves or rejects, with a note that
   the school sees. Approval is refused if the listing's revision has moved
   since submission. Approval writes, in order: the listing to `approved` in
   the seller's tenant, then the catalogue entry to `listed` and the review to
   `approved` in the open tenant, then the operator's own audit row in the
   platform tenant. Each step is idempotent, so a failure part-way is retried
   by approving again.
3. **Any lesson change** - a playlist edit, a lesson's title, description,
   media, length or visibility - moves an approved or pending listing to
   `changed` and bumps its revision, by trigger, in the same transaction as the
   change. A changed course cannot be ordered (0095). The school resubmits, and
   the catalogue entry shows `under_review` until we approve again.
4. Withdrawal by the school takes the entry off the shelf and touches no
   purchase.

The queue is in the open tenant because a school's request cannot find the
platform tenant: it is not seeded, and adding a keyhole for it would be a
fourth definer function after 0025 called `app_list_schools` "the third and
last". The open tenant is ours, is found by the keyhole sign-in already uses,
and holds everything else about the network. The review console screen is
`S3-WEB-14`.

### C7, C8, C9

- **Refund terms are a snapshot** on the buyer's record: 7 days, 20% watched,
  copied at purchase so the terms shown are the terms held. The rule is one
  function (`networkRefundDecision`). The refund request, the platform's
  decision on disputes and the GST credit note are `S3-API-51`; how much was
  watched is written by playback, `S3-API-52`.
- **Access is kept.** The buyer's record moves only from paid to refunded, and
  a network seat in the seller's tenant is revoked only by its order's refund,
  both by trigger. Withdrawing a course or a seller leaving changes the
  catalogue and nothing a buyer holds. Playback (`S3-API-52`) reads the
  seller's content by tenant id, which does not depend on the seller being
  active.
- **No discussions.** A course discussion seats pupils of the seller's tenant
  (0052). A network seat names no pupil, so it takes no seat, by construction.

### Playback (`S3-API-52`)

An open learner names one of their own purchases. It is read in the open
tenant and reconciled with the seller's order, and only a paid one goes on.
Then one read-only transaction in the seller's tenant, its id taken from that
purchase row, finds the **active `course_entitlement` held by the buyer's
number for that very order**, and the course's lessons through it. No seat, no
lessons - so a refund at the seller stops playback even before the open record
has caught up. The grant is the library's usual ten-minute one for the
seller's media (`LibraryService.mintGrant`), issued to the buyer's number, not
their account. The same rules as the checkout: no policy reaches across, no
definer function.

Progress is `network_lesson_progress` in the open tenant (0102), with the
school sync's replay rules. Nothing is written at the seller (C6). Each write
recomputes `network_purchase.watched_bp` in the same transaction - the share
of the course's running time reached or spent, capped per lesson, a finished
lesson in full, rounded down; by lessons finished when nothing is timed - and
only ever raises it. That is the number `S3-API-51`'s refund rule reads.

### Refunds and disputes (`S3-API-51`)

A learner asks on one of their purchases (`POST /open/purchases/:id/refund`).
`networkRefundDecision` reads the purchase's own snapshot - `refund_days`,
`refund_watch_limit_bp` against `watched_bp` - and the request becomes one of:

- **policy**: refunded at once. Three transactions, one tenant each: the
  request is written in the open tenant (`network_refund_request`, 0109, one per
  purchase - a second is a 409); the seller's refund path runs in the seller's
  tenant as the seller (`PurchasesService.refundForNetwork`, the same
  `refundWithin` and `refundedWithin` the seller's own refund uses, so the
  aggregator is asked first and a refusal changes nothing there); then the
  request and the purchase are marked refunded in the open tenant. A refusal is
  recorded as `failed` and asking again retries. A crash between the last two
  is finished by reconciliation, which now also settles any waiting request
  when the seller's order is refunded.
- **dispute**: waits for Campus OS. Deciding is the platform tenant's
  `network_disputes` cell on `role_permission` (R reads the queue, A decides),
  checked by `PlatformPermissionGuard` - not the `platform_operator` role, which
  remains the support door into a school. Approval claims the request (so two
  approvals are one refund and a 409) and runs the same seller path; a decline
  needs a note the learner reads. Both are audited in the open tenant and in
  the platform tenant's own trail.

The seller's trail names the actor "Campus OS" and the reason in a fixed
phrase; the learner's words stay in the open tenant (C6). The refund goes out
with `reverse_all`, so both Route legs - the seller's and, since `S2-PAY-14`,
the platform's commission - come back through ADR-0015's code; nothing rests
with the platform.

**Every network refund carries a GST credit note** (0110,
`course_credit_note`, CGST s.34): issued in `refundedWithin` for a network
order, so the seller's own refund, the learner's, Campus OS's decision and the
aggregator's refund notice all get one. It is numbered from the campus's
`credit_note` series (a third `invoice_series.supply`, opened with prefix `CN`
when the school has not set one) by 0016's allocator, and a trigger copies its
amounts, rate, HSN/SAC, GSTIN, place of supply and the invoice it reverses from
the order. In-school course refunds do not get one yet: `S2-PAY-17`.

Nothing seeds the platform tenant's roles, so whoever sets up the platform
grants `network_disputes` by hand, as `platform_operator` is today.

### The commission seam (`S2-PAY-14`)

Not built. The order already carries the seller's split (creator and school
paise) and the transfer is one Route leg of the whole amount (ADR-0009's
addendum). A commission or a statutory withholding is a second leg on the
same order, decided where the transfer is built (`placeOrder`), and recorded on
the order beside the split. Nothing here assumes there is only one leg beyond
what ADR-0009 already does, and that ADR is the one `S2-PAY-14` supersedes.

## Rejected

**A policy letting the open tenant read approved listings in schools.** One
permissive policy is ORed with every other, and becomes every school's catalogue
readable by anybody who can name a tenant. 0034 refused it first.

**A `SECURITY DEFINER` catalogue function.** Narrower than a policy, and still
a function that reads every school's rows on every shelf view. The copy is
written once per approval by a person, and read many times by nobody's
privilege.

**Option B, the platform as merchant of record.** Schools still need GST
registration to license to us, their share would rest with the platform, and we
would carry consumer liability for content we did not make.

**Option C, platform-owned courses only.** Fastest, and it is not what the owner
chose: schools sell (C1). It is in effect the platform's own seller tenant
under this design.

**The buyer as a user of the seller's tenant.** It is how S3-API-10 links a
family to a school, and it is exactly what C6 forbids: the seller would hold a
phone number and a name.

**An outbox to mirror the entitlement.** A job that copies the capture into the
open tenant needs its own retry, ordering and dead-letter story. Reconciling on
read gets the same answer from the seller's order, which is the truth anyway.

## Consequences

- A sale is visible in the seller's books exactly as an in-school sale is,
  with "network" as its kind and a number as its buyer.
- The catalogue is as fresh as the last approval. A lesson change takes the
  course off sale at once, but the entry says `under_review` only once the
  school resubmits or a checkout finds it; until then a checkout is refused
  with that reason.
- New items: `S3-WEB-14` (review screen), `S3-API-51` (refunds and disputes),
  `S3-API-52` (playback and progress for network buyers).
