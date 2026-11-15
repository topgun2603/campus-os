# Architecture decision records

One file per decision that would be expensive to reverse. They exist because
Claude starts every session with no memory of the last one — without a written
record, the same debate reopens every few weeks and the answer drifts.

An ADR is worth writing when the decision:

- shapes more than one slice, or
- rules out an option someone will reasonably suggest again, or
- creates work or risk that is not obvious from the code

Record the option you rejected and why. A decision without its alternative
reads as an assumption, and assumptions get quietly overturned.

Numbering is sequential and permanent. Superseding an ADR means writing a new
one that says so — never editing the old one.

This table listed only `0001` until `ADR-0008` was written, while five others
had been added beside it. An index that is missing most of what it indexes is
worse than none, because it is read as complete.

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-api-framework.md) | NestJS over Django for the API | Accepted |
| [0002](0002-openapi-contract-is-the-artifact.md) | The committed OpenAPI contract is the artifact, not the code | Accepted |
| [0003](0003-plain-sql-migrations.md) | Plain SQL migrations, applied by a runner we own | Accepted |
| [0004](0004-authentication.md) | Two ways in, asymmetric tokens, and one hole in row level security | Accepted |
| [0005](0005-authorization.md) | Permissions in OpenFGA, role assignment in Postgres | Superseded by [0006](0006-permissions-in-postgres.md) |
| [0006](0006-permissions-in-postgres.md) | Permissions are columns on `role_grant` | Accepted |
| [0007](0007-payment-aggregator.md) | Razorpay Route for collection and split settlement | Accepted |
| [0008](0008-sms-provider.md) | SMS through AWS, and the DLT paperwork that is not code | Accepted |
| [0009](0009-one-settlement-leg.md) | A payment settles in one leg, to the school | Accepted; superseded for network course sales by [0015](0015-platform-commission-leg.md) and for marketplace orders by [0022](0022-marketplace-vendor-legs.md) |
| [0010](0010-workflows-run-inside-the-api.md) | Workflow activities call the application's own services | Accepted |
| [0011](0011-offline-sync-engine.md) | The mobile apps sync through our own engine, not PowerSync | Accepted |
| [0012](0012-gst-supplier-particulars.md) | Invoices carry the supplier's GSTIN and the place of supply | Accepted; assumptions open with the CA |
| [0013](0013-lesson-video-on-mux.md) | Lesson video on Mux | Accepted |
| [0014](0014-network-catalogue.md) | The network catalogue: the seller's tenant keeps the sale, the open tenant keeps the buyer | Accepted |
| [0015](0015-platform-commission-leg.md) | The platform's commission on a network sale is a second Route leg | Accepted; TCS s.52 open with the CA, risk accepted |
| [0016](0016-claude-paper-drafting.md) | Claude drafts exam papers as a paid add-on, from the school's own bank; embeddings by multilingual-e5-base | Accepted |
| [0017](0017-claude-reads-answer-sheets.md) | Claude reads scanned answer sheets as a paid add-on; the school chooses the model; no OCR vendor | Accepted |
| [0018](0018-consent-for-childrens-data.md) | The school collects consent for its pupils; the platform is the processor and records the evidence | Accepted |
| [0019](0019-transport-geography-without-postgis.md) | Transport stops are lat/lng and a radius with a haversine function, not PostGIS; location history is kept 90 days | Accepted |
| [0020](0020-learning-marketplace.md) | The learning marketplace: its own Next.js app and domain, one creator tenant per creator, a dynamic creator commission (30% default) on the existing terms table, only adults sign up, and a parent adds and pays for their children (amended 2026-10-28, META-73) | Accepted; tax points open with the CA |
| [0021](0021-impersonation-extends-the-support-session.md) | Acting as a school's user extends the support session; it does not replace it | Accepted |
| [0022](0022-marketplace-vendor-legs.md) | Marketplace orders settle to the vendor, held until shipped, with a commission leg | Accepted; TCS s.52 open with the CA |
| [0023](0023-public-web-ui-on-tailwind-and-shadcn.md) | The public web UI is Tailwind CSS and shadcn/ui on the brand tokens, light by default; hand-written CSS rejected | Accepted |
| [0024](0024-shorts.md) | Shorts - free vertical clips for discovery, and vertical lessons in courses | Accepted |
| [0025](0025-lms-separate-product-shared-core.md) | The LMS is a separate product on a shared core | Accepted; "not sold separately" superseded by [0026](0026-five-products-sold-alone-or-bundled.md) |
| [0026](0026-five-products-sold-alone-or-bundled.md) | Five products (ERP, LMS, Transport, Marketplace, Careers) sold alone or bundled, per student, on a shared school roster filled by import | Accepted |
| [0028](0028-bus-positions-are-telemetry.md) | Bus positions are telemetry: trips are audited, fixes are not; newest fix in Redis, history in Postgres, streamed as server-sent events | Accepted |
| [0029](0029-modules-plug-in-inside-five-products.md) | Fourteen plug-in modules inside five products: switched per school from a date, priced as add-ons, not loaded when not held | Accepted |
| [0031](0031-local-shops-cash-and-collection.md) | Every seller offers delivery, collection and cash; cash goes to the seller directly, up to a ceiling; anyone with a phone can buy; distance by haversine on our own place list | Accepted for the storefront; tax points open with the CA; a print job is paid online ([0032](0032-what-a-seller-pays-and-when-a-shop-sees-a-file.md)) |
| [0032](0032-what-a-seller-pays-and-when-a-shop-sees-a-file.md) | A seller pays ₹499 a month up to ₹10,000 of sales, and 5% on all of them above; the buyer pays a platform fee, about 5% to start; a shop opens a buyer's file only once the job is paid; an unpaid seller is hidden from search | Accepted; how the fee applies is partly open |
| [0033](0033-plans-are-packages-of-products.md) | A plan is a package of products and the optional modules it includes, at its own price; every school is on one; products alone open modules; MRR counts a school once | Accepted; settles DEC-10 |
| [0034](0034-exam-planner-and-internal-assessment.md) | An exam planner on the existing exam, paper and mark-sheet tables, with marks-only papers; the teacher publishes their own marks, with no HOD sign-off; an assessment scheme per class and term; attendance and homework internal marks calculated, then confirmed and frozen by the teacher | Accepted |
| [0035](0035-chat-is-its-own-module-in-the-school-erp.md) | Chat is its own module key, `chat`, owned by the School ERP in the Communication module; R takes part, W moderates, A reads what one is not in; every role holding smart_lms got chat at the same level, so nobody gained or lost it | Accepted; amends [0029](0029-modules-plug-in-inside-five-products.md) on chat |
