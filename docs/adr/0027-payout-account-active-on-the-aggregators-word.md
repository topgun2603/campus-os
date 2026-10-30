# 27. A school's payout account is active on the aggregator's word; when that word is stale or out of reach, the last one stands

Date: 2026-10-30 · Status: proposed - shipped as the conservative default, for the owner to confirm · Item: S2-PAY-19

## Context

`payout_account.status = 'active'` is what lets a school collect
(`collectingDestination`, every order's Route transfer) and the only KYC
evidence the network's C4 check reads (`networkSellerGaps`, S3-API-16). Since
S2-PAY-13 it was written by people: the operators' onboarding path, or the
school's own staff - two of them since S1-API-29. Two people attesting is still
not Razorpay saying the linked account has finished KYC.

S2-PAY-19 asked for Route's own word, and left one question open: what a school
may do while that word is stale or Route cannot be reached.

## Decision

1. **Route's word is recorded beside the account** (`aggregator_status`,
   `aggregator_account_ref`, `aggregator_status_at`, migration 0205), from:
   - Route's `account.*` webhooks (`activated`, `under_review`,
     `needs_clarification`, `suspended`, `rejected`), found by the linked
     account id we recorded (`app_resolve_payout_account`);
   - `GET /v2/accounts/{id}`, asked whenever a person asks for the account to
     be active (the direct write or a proposal's approval) and by
     `POST /v1/settlements/account/refresh`.
2. **Active only on `activated` about that same account.** A trigger refuses an
   active school account otherwise; a word about a different linked account
   counts for nothing. Creators are untouched: 0160 already ties theirs to KYC
   the platform approves only on a Route-activated account.
3. **Route moves the status both ways, never past a person.** `activated`
   raises a pending account to active; any other word drops an active one to
   pending. A suspension a person made stays until two people lift it, and
   lifting it still needs Route's `activated`. Lowering stays one person's act.
4. **Stale or unreachable: the last word stands.** There is no clock on it.
   When Route cannot be asked, nothing changes: an account it had activated
   keeps collecting; one it had not cannot be made active (503, nothing
   written). An older webhook never replaces a newer word.

## Rejected

- **Expire the word after N days.** Every school would stop collecting the day
  the webhook endpoint or Route's API is down long enough - on fee-deadline
  evening that is the worst failure this platform could have - and Route
  already tells us, by webhook, when it suspends an account.
- **Ask Route inside the C4 check and every checkout.** An outside call inside
  the transaction that holds the account row; and a checkout that fails when
  Route's onboarding API is slow, although its payments API is not. The webhook
  and the refresh keep the word current instead.
- **Trust the school while Route is unreachable.** That is the gap the item
  exists to close.

## Consequences

- An account Route has activated but which a person set to `pending` is raised
  again by the next webhook or refresh: `pending` now means "waiting on Route".
  To stop collecting on purpose, suspend.
- Accounts already active when 0205 ran were lowered to pending, since none
  had Route's word. No live Razorpay keys exist yet (ADR-0007), so none was
  collecting.
- The exact set of Route's account words has not been seen from a live
  account (as ADR-0007 records for the order calls); anything but `activated`
  is read as "not yet".
