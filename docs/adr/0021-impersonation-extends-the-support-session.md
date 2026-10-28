# 21. Acting as a school's user extends the support session; it does not replace it

Date: 2026-10-28 · Status: accepted · Item: S4-PLT-03

## Context

The handoff's platform console lists "impersonate (logged)" on
`/platform/tenants`, a route `POST /platform/tenants/:id/impersonate`
("time-boxed, logged, visible to the school"), and audit events for
"impersonation start/stop". Its open question assumes sixty minutes.

The repository already had a door into a school: the **support session**
(migration 0025, `S2-WEB-06`, used by the console since `S3-WEB-14`). An
operator holding the `platform_operator` role opens a whole school with a
reason, for a time box; the grant is a row in the school's own tenant
(`impersonation_grant`), read on every request so ending it takes effect at
once; every audit event carries `impersonated_by`; and PermissionGuard lets
that session past every module the school's plan has open. It is the
platform's onboarding path - it alone names a school's payout account
(`S2-PAY-13`) - and it already refuses AI confirm and consent.

What the support session is not: acting **as a person**. It acts as the
operator with every module, so "the head teacher says her attendance screen
is empty" cannot be seen as she sees it, and everything it does is done with
more authority than anyone at the school holds.

## Decision

**Extend the support session; do not replace it.** One table, one token claim,
one liveness check, one place it ends, one list the school reads.

1. `impersonation_grant` gains `target_user_id`, `target_label` and
   `read_only` (0152). NULL target is the whole-school support session,
   unchanged. A target is **acting as that user**: the token's subject is the
   user, with their own roles and branches as their own sign-in would carry,
   and `imp.mode = 'user'` names the operator and the grant. The middleware
   refuses a token whose kind disagrees with its row.
2. Who may: a new platform cell, `platform_impersonate` (0153, preset A for
   the operator role), checked by `PlatformPermissionGuard` - a row, not the
   role's name. The support session keeps its own guard.
3. The box: thirty minutes by default, sixty at most, refused above that by
   the API and by a CHECK on the row. It ends on expiry, on `POST
   /auth/logout` with its token, or from the platform console - all of them
   UPDATEs the next request sees.
4. Both people on every row: the audit context's actor is the user and
   `impersonated_by` the operator, so every event written during the session
   - the start, each mutation in its own transaction, the end - names both.
   The school's existing `GET /support-sessions` lists these sessions with
   whom they acted as.
5. **What it may never do is one rule in PermissionGuard**
   (`authz/acting-as.policy.ts`), asked before the route's own requirement and
   on routes that declare none:
   - a read always reaches the ordinary check, which answers as the user;
   - a write on `invoicing_payments`, `fee_payments`, `course_purchases`,
     `donations`, `staff_hr_payroll` or `claude_addon` (money: payout account,
     refunds, payments), `consent`, or `roles_audit` (roles and permissions)
     is refused;
   - a write that declares no module - AI confirm, an approval decision,
     anything on the platform - is refused: it **fails closed**, so a new
     undeclared route is refused until somebody decides otherwise;
   - acting as a parent's or a pupil's account (a live grant with
     `own_children` or `own_record` scope - rows, not role names) is
     read-only: every write is refused;
   - the one exemption, `@AllowWhileActingAs()`, is on sign-out.
   Chaining is refused twice over: the platform guards refuse any caller who
   is inside a school, and so does this rule. One operator holds at most one
   live session per school; a different one is refused, not stacked. The
   platform tenant is not a school, so its users cannot be named.
   Chat's socket refuses an acting-as token outright: the HTTP guard does not
   stand on it.
6. The school's say: `tenant.impersonation_allowed`, default **allowed and
   always logged**, read (R) and set (W) by the school behind `roles_audit`
   (`/support-sessions/policy`). Off, a new acting-as session is refused. It
   does not touch the whole-school support session. This default is an owner
   question.

## Rejected

**Replace the support session with acting as a user.** The support session is
the onboarding path that names a school's payout account, and it is how
support repairs a school with no working administrator - there may be nobody
to act as. Replacing it would remove both, or put "change the payout account"
back into a session that must never move money.

**Apply the acting-as refusals to the support session too.** Correct in
spirit, and it would break `S2-PAY-13`'s onboarding today. The support
session keeps exactly the refusals it had; tightening it is its own item if
the owner wants it.

**A per-controller check** (`if (isImpersonated()) throw` in each service).
That is how AI confirm, consent and payout proposals were refused for the
support session, and it is a list somebody has to remember to extend. One
rule that fails closed cannot be forgotten by a new route.

**A separate table for acting-as sessions.** A second list for the school to
read, a second liveness check, and a second place a session can fail to end.

## Consequences

- A whole-school support session and an acting-as session are told apart
  everywhere by `currentContext().actingAs`; `isSupportSession()` (which
  widens reach to the whole school) is false while acting as a user, and
  `isImpersonated()` answers "is the platform inside" for refusals.
- No new SECURITY DEFINER function: the operator's look-up of the user runs
  under the school's own tenant context.
- Undeclared write routes are unreachable while acting as somebody. If one
  should be reachable, it says so with a module, and the policy decides.
