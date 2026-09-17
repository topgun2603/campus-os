# 7. Razorpay Route for collection and split settlement

Date: 2026-09-18 · Status: accepted · resolves the first half of `DEC-02`

## Context

The design non-negotiable is blunt: *"Money through escrow — funds never rest
with the platform. The aggregator splits at settlement."* A school's fees are
the school's money from the moment a parent pays, and this platform must never
be the thing holding them.

`DEC-02` asked two questions in one line: **which aggregator**, and **what the
split limits are**. The registry has assumed "Razorpay Route" since the backlog
was written, and `S2-API-01`'s finance DTO uses it as the example value for
`provider` — but nothing was decided, so `S2-PAY-01` and `S2-PAY-03` were
blocked and four items (about sixteen days) sat behind them.

The owner answered the first half on 18 September: **Razorpay**.

## Decision

**Razorpay Route.** Not plain Razorpay Payments — Route is the product that
makes the non-negotiable true.

Three reasons, in the order they weigh.

**It is the shape this product actually is.** One platform collecting on behalf
of many schools, each of which needs its own settlement identity. Route's
linked accounts give every school exactly that: the money is attributed to
them at capture and settles to their bank, rather than pooling in ours and
being paid out by us.

**Plain Razorpay Payments would violate the non-negotiable.** Funds would land
in the platform's account and we would be transferring schools their own money
afterwards. That is not escrow, it is us running a float — which is a
different regulatory animal, and the one thing the handoff rules out.

**Nothing in the code has to move.** The registry assumed it, the finance
endpoint already returns `provider` as a nullable string with "Razorpay Route"
as its example, and `S2-DAT-02`'s payment rows carry an escrow state rather
than a vendor's vocabulary. This decision confirms an assumption rather than
overturning one.

## Consequences

- **Each school needs a linked account id.** That is a new column and an
  onboarding step, and it is the thing without which a school cannot be paid.
  A school with no linked account can be invoiced and cannot collect.
- **Webhooks are the source of truth, not the browser.** A parent's device
  closing mid-payment must not lose a payment, so capture is confirmed by
  webhook, verified by signature, and made idempotent on the event id. This is
  the part of `S2-PAY-01` most likely to be got wrong.
- **Reconciliation is against Razorpay's settlement report,** not against our
  own arithmetic. `S2-API-01` already returns `inEscrow` and `settled`
  separately for exactly this.
- **No limits or fees are recorded here, deliberately.** Transfer counts per
  payment, settlement timing and commission are Razorpay's to state and change,
  and they differ by account. They must be read from their current
  documentation and the account's own configuration, not hardcoded from
  somebody's memory of them — including mine. **I have not verified current
  numbers and this ADR asserts none.**
- **Credentials never enter this repository, and never enter a conversation.**
  Key id and secret go to Secrets Manager and are injected the way
  `DATABASE_URL` already is, in `secrets` rather than `environment`, so they are
  not written into a task definition revision that is kept forever.
- **The second half of `DEC-02` is still open** and is now `DEC-08`: how many
  legs a payment splits into and what constrains each. `S2-PAY-01` does not
  need it — an order, a webhook and a reconciliation are the same whatever the
  split — so it is unblocked. `S2-PAY-03` is the item that cannot start without
  it, and stays blocked.

## Rejected

**Cashfree Easy Split, PayU, and the rest.** Comparable products solving the
same problem. Recorded honestly: **no bake-off was run.** The owner chose
Razorpay, it was already the standing assumption, and the cost of the decision
is mostly the integration rather than the vendor. If Route turns out to have a
limit this product cannot live with, that is the reason to revisit — not a
feature comparison nobody has time for.

**Plain Razorpay Payments with our own payout logic.** Cheaper per transaction
and much worse. It puts school money in the platform's account, makes us
responsible for paying it out, and turns a settlement bug into somebody's
salary not arriving. It also needs a licence we do not have.

**Two aggregators behind an abstraction.** A port with one implementation is
design; a port with two is a second integration to keep working, and the
abstraction always leaks at the webhook. One vendor, and a seam thin enough to
replace if it comes to that.
