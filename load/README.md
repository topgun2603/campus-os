# Load model: results day and the fee deadline

The blueprint (`docs/stack-blueprint.html`, section 9) says it plainly:
exam-result publication and the fee due date each run **roughly 50× normal
traffic, and both are date-certain**. Production has no autoscaling yet
(`infra/production/README.md`, "Known gaps"), so the only defence is to know in
advance how many tasks a given number of schools needs on those two days. This
directory is how to find out. It is S3-OPS-02.

```
load/
  baseline.js        a normal school day - the 1x the spikes are fifty times
  results-day.js     the push lands, every family reads results
  fee-deadline.js    the last evening before an instalment is due
  lib/model.js       every number, with its source (pure, unit-tested)
  lib/journeys.js    what parents and staff do, as API calls and pauses
  lib/config.js      environment variables, sessions, the safety checks
  razorpay-stub.mjs  a fake aggregator for PAYMENTS=stub
  test/              node --test for the arithmetic (runs in `pnpm test`)
```

It lives at the root rather than in `services/api` because it tests a deployed
system - API, database, load balancer - not a package, and k6 is not Node. It
is not a workspace package; `package.json` here only tells Node these `.js`
files are ES modules.

## The model

### One school

Rates are **per school**, and a run multiplies them by `SCHOOLS`. The school is
the one `pnpm load:seed` builds: 1,200 children (twelve grades, four sections of
twenty-five), 960 families (one in four has two children), four accounts
clerks, two published exams of five subjects each, and an unpaid second
instalment for every child.

### Normal, which is what 50× is fifty times

**These are assumptions, not measurements.** The handoff has no non-functional
numbers, and nothing is live to measure. They are written down so they can be
argued with, and `lib/model.js` is the one place to change them.

| Journey | Assumption | Per school, per second | Per hour |
| --- | --- | --- | --- |
| Parent opens the app | 2 opens per family per school day, 07:00–21:00 | 0.0381 | 137 |
| Staff finance view | 12 per clerk per day | 0.00095 | 3.4 |
| Payment opened | each family once per quarterly instalment, spread over 60 school days | 0.00032 | 1.1 |

"Normal" is the average over the active hours. The blueprint does not say
whether its 50× is over the average or the busiest normal hour; reading it
against the average is the more demanding interpretation.

### The spikes

| | Peak, per school | Shape (`full`) |
| --- | --- | --- |
| **Results day** | 1.9 results checks/s on top of the normal 1×, so 50× in all, about 6.5 requests/s | 5 min normal, 2 min ramp, 15 min at 50×, 15 min decay to 10×, 5 min back to 1× (42 min) |
| **Fee deadline** | 1.9 app opens/s, 57 payments opened/hour, staff views at 50× | 5 min normal, 10 min ramp, 30 min at 50×, 10 min down (55 min) |

A bottom-up estimate, so 50× is not taken purely on trust:

- **Results day:** 85% of families open the app within 30 minutes of the push,
  1.4 times each (two parents, a second look), and the first ten minutes run at
  twice the half-hour average. That gives **1.27 checks/s per school**. The
  model's 1.9 is 1.5× that.
- **Fee deadline:** 30% of families pay on the last day, 20% of those in the
  peak evening hour. That gives **58 payments/hour per school**. The model's 57
  matches it.

So the blueprint's figure holds up, and where the two disagree the model is the
heavier. `test/model.test.mjs` fails if they drift more than 2× apart.

### What each journey does

Each request is tagged with its route (`name:GET /v1/exams/results`), so the
thresholds are per route and a child's id does not split the results into a
thousand series.

- **Parent app open:** `POST /v1/auth/refresh` (most opens, see below), then
  `GET /v1/me/children`; one open in ten also reads a child's results. The
  parent app (`apps/mobile`) calls exactly this pair on open.
- **Parent results check:** refresh, children, then
  `GET /v1/exams/results?studentId=` for each child with 8–20 s reading each.
  30% come back 30–90 s later and look again.
- **Staff finance view:** `GET /v1/finance/collection`, then a page of
  `GET /v1/finance/outstanding`, with pauses.
- **Payment opened (fee desk):** a page of arrears, then
  `POST /v1/payments/orders` for an invoice. In stub mode it then waits out a
  checkout (15–45 s), delivers the signed capture webhook, and reads
  `GET /v1/payments/:id` the way a confirmation screen polls.

**Most app opens begin with a refresh.** The access token lives fifteen
minutes, and an app opened after a longer gap refreshes first (80% of opens on
a normal or deadline day, 95% after the results push). A refresh is not a read:
it locks the session row, revokes it, inserts a new one and writes an
`audit_event`. Results day looks like read traffic and is three writes per app
open.

### Pass or fail

Also assumptions, since there is no SLO. The target is a results screen inside a
second on a mid-range phone on 4G, which leaves the API about half of that.

| Threshold | Limit |
| --- | --- |
| `http_req_failed` | < 1% (expected refusals such as a 501 with no aggregator are excluded per request) |
| `checks` | > 99% (a 200 carrying an empty result list fails a check) |
| `dropped_iterations` | 0 (k6 could not start a journey on time because the server got slow enough to use up the VU pool) |
| `sessions_lost` | 0 (a refresh refused with 401, so a parent would be signed out) |
| refresh / results p95 | < 500 ms (p99 < 1.5 s) |
| children p95 | < 300 ms |
| finance reads p95 | < 1 s |
| payment order p95 | < 1.5 s, including the aggregator |
| payment status p95 | < 300 ms |
| webhook p95 | < 1 s (Razorpay allows 5 s) |

## Running it

k6 is not a dependency. Run it from the pinned Docker image, `grafana/k6:1.0.0`
(digest `sha256:f21270290d702cbf0a7d6ba5d7ed100b63bcb233b558b885ed787547b3488279`).

### 1. Seed, before every run

```bash
corepack pnpm load:seed                              # one school, 400 sessions
corepack pnpm load:seed --schools 5 --sessions 2000  # bigger runs
```

This builds `load-school-01` and up, with their own tenants: Greenwood is left
alone. It is idempotent and deterministic like `pnpm seed`, and refuses to run
when `NODE_ENV=production`. Parent numbers start `+915`, a range no Indian mobile
uses, so if an SMS provider is ever wired up a code reaches nobody.

**Sessions are the one thing a rerun replaces, and a run needs fresh ones.**
Parents sign in with an SMS code that a load generator cannot read. So the seed
issues sessions directly, one per k6 VU, valid 24 hours, and writes their refresh
tokens to `load/.sessions/sessions.json`. Git ignores that file, and it should
not leave the machine. Refresh tokens are single use, so a run consumes them.
Rerun the seed before the next run, or the first refresh in each VU is treated
as token theft (`sessions_lost`). The seed revokes the previous set and records
an `auth.sessions_issued` audit event in each load tenant.

`setup()` refuses a run that would need more sessions than the file has. Two
VUs sharing a token would revoke each other. The refusal message gives the
`--sessions` value to use.

### 2. Locally

Use your own API on its own port (the database can be shared):

```bash
corepack pnpm build
PORT=3300 node --env-file-if-exists=.env services/api/dist/main.js
```

Then, from the repository root:

```bash
docker run --rm -v "$PWD/load:/load" -w /load \
  -e BASE_URL=http://host.docker.internal:3300 \
  grafana/k6:1.0.0 run results-day.js
```

On Git Bash for Windows, prefix with `MSYS_NO_PATHCONV=1` and use a Windows
path for the volume (`-v "F:/path/to/repo/load:/load"`).

`PROFILE` defaults to `smoke`, which runs the same shape squeezed into about 90
seconds. A run nobody configured stays small. **A smoke run proves the
scripts work. It is not a capacity result**: on a laptop the API, Postgres and
k6 compete for the same cores. To keep a shared machine usable, use
`SCHOOLS=0.5` or `1` there.

### 3. Payments

Opening a payment writes a pending row and then calls Razorpay **inside the same
database transaction**. With no keys configured, which is every local machine,
the API reads the invoice, inserts the pending row, fails to create the order
and rolls back with **501**. `PAYMENTS` says which of three worlds the target is
in:

| `PAYMENTS=` | Order answers | What runs |
| --- | --- | --- |
| `unconfigured` (default) | 501, expected | Everything up to the aggregator call. The cost of the call itself is not measured. |
| `stub` | 201 from `razorpay-stub.mjs` | The full path: order, a signed `payment.captured` webhook, the status read. No aggregator exists, so no money can move. |
| `razorpay-test` | 201 from a real Razorpay **test** account | Orders against the sandbox; no webhook is forged, since that would credit an invoice the sandbox never captured. The run aborts on the first order answered with a key that is not `rzp_test_`. |

Stub mode, locally:

```bash
STUB_LATENCY_MS=250 node load/razorpay-stub.mjs     # 127.0.0.1:3399
PORT=3300 RAZORPAY_BASE_URL=http://127.0.0.1:3399 RAZORPAY_KEY_ID=rzp_test_loadstub \
  RAZORPAY_KEY_SECRET=x RAZORPAY_WEBHOOK_SECRET=load-secret \
  node --env-file-if-exists=.env services/api/dist/main.js
docker run --rm -v "$PWD/load:/load" -w /load -e BASE_URL=http://host.docker.internal:3300 \
  -e PAYMENTS=stub -e WEBHOOK_SECRET=load-secret grafana/k6:1.0.0 run fee-deadline.js
```

Raise `STUB_LATENCY_MS` to see what a slow aggregator on deadline evening does
to the connection pool. That is the question stub mode exists to answer.

Every order carries one Route transfer of its whole amount to the school's
linked account (`S2-PAY-05`), and a school without an active one cannot open a
payment at all. The load seed therefore gives each load school a synthetic
account, `acc_loadstubNNNN`, and the stub refuses any order that does not carry
exactly one transfer of its whole amount. Those ids exist at no aggregator: for
`razorpay-test`, point each load school's payout account at a linked account
that exists in that test account first, or every order is refused there.
Captured stub payments mark load invoices paid; later orders for those invoices
answer 409, which counts as expected.

### 4. Against an environment

- **Never production.** The seed refuses to run there, and the model writes sessions, payments and audit rows.
- Seed where the environment's `DATABASE_MIGRATION_URL` is reachable, which in
  AWS is from inside the VPC, the same place migrations run. Then bring
  `sessions.json` to the machine running k6. It holds live credentials for 24
  hours: move it the way you would move a password.
- Seed as many schools as you model (`--schools`), so the load spreads across
  tenants as it will in life. `SCHOOLS` above the seeded count works but warns.
- Run `baseline.js` first. A target that fails at 1× tells you nothing at 50×.
  Then `PROFILE=full`. Use `SPIKE=10`, then `25`, to step up to 50.
- Run k6 from a machine outside the target with the bandwidth for it. A full
  results-day run at 20 schools is about 130 requests/s and up to ~5,300 VUs,
  which is comfortable for one k6 process.
- Keep the results: add `--summary-export=summary.json`, or
  `--out json=run.json` for every sample.

### Variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `BASE_URL` | `http://localhost:3000` | The API, without `/v1` |
| `PROFILE` | `smoke` | `smoke` (≈90 s) or `full` |
| `SCHOOLS` | schools in the sessions file | Multiplies every rate |
| `SPIKE` | `50` | The peak multiple; the decay shoulder scales with it |
| `PAYMENTS` | `unconfigured` | `unconfigured`, `stub` or `razorpay-test` |
| `WEBHOOK_SECRET` | none | Required for `stub`; the API's `RAZORPAY_WEBHOOK_SECRET` |
| `SESSIONS` | `./.sessions/sessions.json` | The seed's output, relative to `load/` |

## What it does not cover

Each of these is a real part of the two days that the model leaves out, and the
reason.

- **Parents reading fees.** No route exists for it. The parent app's fees
  screen (S3-MOB-06) will read through the change feed (S3-MOB-03), which is
  not merged. On the fee deadline the parent journey is refresh plus children,
  which is the part that exists.
- **Parents opening a payment.** The shipped parent preset is `R` on
  `invoicing_payments` and `POST /v1/payments/orders` requires `W`, so a parent
  gets 403 (`services/api/test/load-seed.test.mjs` pins this down). The fee desk
  opens payments at the volume families will, from accounts sessions. The
  server's work is the same apart from the permission lookup. When parents can
  pay, move the journey onto parent sessions.
- **OTP sign-in.** Some parents will be signed out on results day, or on a new
  phone. A code request costs an scrypt hash, and so does a verification. The
  code arrives by SMS, which k6 cannot read, and the model starts from existing
  sessions instead.
- **The change feed, push and SMS.** Mobile sync (S3-MOB-03), the results push
  (S3-MOB-10) and SMS (S2-OPS-03) all add load on these days, and none of them
  exists yet.
- **Razorpay's own capacity**, and real webhook retry storms. The stub answers
  as fast as it is told to.
- **Data volume.** One load school is 1,200 children with one term of marks.
  Production will hold many schools, years of `audit_event` rows and warm and
  cold caches that a fresh seed does not have.
- **The edge.** Locally there is no ALB, CDN or TLS in the path.

## What building it found

- **The keep-alive race.** Under load, k6 occasionally got `EOF` on a reused
  connection that the API had just closed (one refresh in a few hundred, in
  each of two smoke runs). The API never logged it. Node's default `keepAliveTimeout` is 5
  s and nothing in the API raises it, while the production ALB keeps idle
  connections for 120 s (`infra/production/load-balancer.tf`). That is the
  known recipe for intermittent ALB 502s: the API's keep-alive must outlive the
  ALB's.
- **Payment orders held a database connection across an HTTP call with no
  timeout.** Fixed by S2-PAY-06: every Razorpay call now has a deadline
  (`RAZORPAY_TIMEOUT_MS`, 10 s by default), and orders, course purchases and
  mandate registrations ask the aggregator between two short transactions
  rather than inside one, so a slow aggregator holds no pooled connection.
  Stub mode with a high `STUB_LATENCY_MS` now shows slow payments and fast
  everything else. Refunds still wait on the aggregator inside their
  transaction, bounded by the same deadline; they are rare and office-driven.
- **Every app open is three writes.** See "most app opens begin with a refresh"
  above.

## Smoke runs when this was written (2026-10-22)

Run on a 4-core Windows laptop with Docker Desktop, against an API on the same
machine, with other work running (CPU at 100% before the third run started).
**These prove the scripts work. They say nothing about capacity.**

| Run | Load | Result |
| --- | --- | --- |
| results-day, smoke, `SCHOOLS=0.5` | 200 requests, 57 journeys, ≤28 VUs, ~1 req/s | All thresholds passed. Results p95 81 ms, refresh p95 111 ms, children p95 30 ms, 0 errors, 0 sessions lost |
| fee-deadline, smoke, `SCHOOLS=2`, unconfigured | 474 requests, ~5 req/s | All thresholds passed. Refresh p95 417 ms, results p95 381 ms, orders 501 as expected; 1 `EOF` (the keep-alive race) |
| fee-deadline, smoke, `SCHOOLS=4`, stub | 890 requests, ~8 req/s, 3 payments captured through signed webhooks | **Failed**: p95s of 2–6 s, 15 dropped iterations. The machine was saturated by other work, so this shows the thresholds and the dropped-iteration guard firing, not a limit of the API |
