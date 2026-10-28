# ADR-0025: The LMS is a separate product on a shared core

- Status: accepted
- Date: 2026-10-28
- Deciders: the owner
- Extends: ADR-0020 (the learning marketplace)

## Context

The owner asked for the LMS (the marketplace site, the Learn app and the creator studio) to be a standalone application, connected to the school ERP that already exists and to its admin.

Several parts are already apart:

- the marketplace runs on its own domain (ADR-0020)
- the Learn app has its own store listing
- learners and creators live in their own tenants (the open learning tenant, one tenant per creator)

What they still share with the school ERP:

- one API process and one deploy
- one Flutter project (the `learn` flavor)
- one platform console with no separate LMS area

Asked why they want the LMS standalone, the owner chose **separate brand and releases**:

- the LMS has its own brand, domain, app and admin section
- LMS releases never put the school ERP at risk, and the reverse holds too
- it is not being made a separate company or sold to other ERPs (2026-10-28)

## Decision

**A separate product on a shared core.**

Separate:

1. **Its own API deployable, `learn-api`.** A second NestJS entrypoint in the same codebase loads only the LMS modules: marketplace, open learning, creator, shorts, network store and playback, and the payments it needs. It runs on its own host and is deployed on its own. The school ERP's `api` stops loading those modules once `learn-api` serves them.
2. **Its own Flutter app.** The Learn app moves out of the school apps' project into its own, with its own versioning and release pipeline. What both apps need lives in a shared Dart package: auth, the generated API client, offline sync and the theme tokens.
3. **Its own admin area.** The platform console gets a "Learn marketplace" section covering course and shorts review, creator KYC, commission, payouts, reports and analytics, with an **LMS operator** preset role. LMS staff see only that section; school support sees only schools.

Shared:

- **The database and tenancy.** Learners and creators stay in their own tenants under the same row level security.
- **Identity.** One phone number is one person. Their memberships (a school, the open learning tenant, a creator tenant) are chosen at sign-in, as they are today.
- **Payments, KYC and GST.** One Razorpay account, Route linked accounts, invoices and refunds.

How it connects to the school ERP:

- **One identity.** The Learn app shows "Your school" when the same number is a school parent or student.
- **Family to school link** (S3-API-10). The school's courses reach the Learn app.
- **"Explore courses" in the school apps.** It opens the Learn app, or its store page.
- **School courses on the marketplace** (network catalogue, with review). Their sales show in the school's own console.
- **School teachers as creators** (S4-API-13), each in their own creator tenant.

## Rejected options

- **A fully separate system:** own repository, database, sign-in and admin, connected to the ERP through an integration API. Rejected because it means about 4 to 6 extra weeks, payments, KYC and GST built and kept twice, and data kept in sync across two databases, for a reason the owner does not have (a separate company, or selling to other ERPs). If that changes, the tenants already draw the line a split would follow.
- **Leaving it as it is.** Rejected because one deploy means an LMS release can take the school ERP down, and the reverse, which is the owner's reason for the change.

## Consequences

- Two API services to run and monitor, from one codebase. CI builds both.
- The Dart package split touches every mobile import once.
- Platform roles gain an LMS-only preset. Course review, shorts review, refunds and moderation move under it.
