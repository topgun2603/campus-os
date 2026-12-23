# Campus OS ERP

A multi-tenant school ERP for the Indian market: ten roles, thirty screens, three
mobile apps, and an AI layer that proposes but never commits.

Design is settled. This repository is the build.

| | |
| --- | --- |
| **Console, public site, API, AI service** | TypeScript / React, Next.js, NestJS, FastAPI |
| **Mobile** | Flutter — parent, student and teacher from one codebase |
| **Data** | PostgreSQL 16 with Row-Level Security, in `ap-south-1` |
| **Plan of record** | [`docs/stack-blueprint.html`](docs/stack-blueprint.html) |
| **Work registry** | [`BACKLOG.md`](BACKLOG.md), generated from [`backlog/items.json`](backlog/items.json) |
| **How we work** | [`CONTRIBUTING.md`](CONTRIBUTING.md) |
| **Rules for AI sessions** | [`CLAUDE.md`](CLAUDE.md) |

## Getting started

```bash
corepack pnpm install          # Node 22+; corepack ships with it
corepack pnpm build
corepack pnpm test

git config core.hooksPath .githooks   # once per clone, guards main
```

`corepack enable` would let you drop the prefix, but on Windows it needs an
administrator shell. `pnpm` is also a root devDependency so that Turborepo can
resolve it without the global shim — that is the only reason it is there.

## The local database

```bash
cp .env.example .env
corepack pnpm db:up            # Postgres 16 with pgvector, Redis, and Temporal
corepack pnpm db:psql          # a shell on it
corepack pnpm db:reset         # destroy the data and start clean
```

All three bind to `127.0.0.1` only. Nothing here is deployed anywhere; the
cloud equivalent is `S1-INF-02`, parked until an AWS account exists.

Temporal runs payroll runs and settlement cycles — work that waits days for a
human and must survive a restart. It uses the Postgres above rather than a
database of its own, creating two of its own inside it, so the stack stays two
data stores rather than three.

CI runs this same `compose.yaml` rather than GitHub service containers, so
there is one definition of the database and no second copy to drift from it.

```bash
corepack pnpm db:migrate          # apply everything pending
corepack pnpm db:migrate:status   # what is applied, what is not
```

```bash
corepack pnpm seed                # one realistic school to develop against
corepack pnpm seed:library        # its library: books, copies, loans, fines, holds
corepack pnpm seed:library kr-school   # or any school, by its slug
```

Greenwood Public School: two campuses, thirteen sections, 156 children with
guardians, staff in the roles the handoff names, and the preset permission
matrix applied. Deterministic and idempotent — the same children in the same
sections every time, and running it twice changes nothing. It refuses to run
when `NODE_ENV=production`.

Sign in as `principal@greenwood.example` with `sandbox school password`, or as a
parent on any `+9190000xxxxx` number, taking the code from the API log. The
Grade 10 pupils at Anna Nagar have logins of their own on `+91900020xxxx`, the
last four digits their admission number, for the student app.

Migrations are plain SQL in `db/migrations`, applied in filename order, one
transaction each. An applied migration is immutable — it is checksummed, and the
runner refuses to continue when a file changes, because otherwise two databases
report the same version while holding different schemas. Write a new migration
instead. Reasoning in `docs/adr/0003-plain-sql-migrations.md`.

The application connects as `campus_os_app`, never as `postgres`. Postgres
exempts superusers and table owners from row level security, so an application
connected as either would pass every tenant-isolation test while enforcing
nothing at all — and the leak would only appear once a second school existed.
`DATABASE_URL` and `DATABASE_MIGRATION_URL` are separate for that reason.

`campus_os_app` holds exactly what the migrations grant, table by table, and
nothing by default: neither `docker/postgres/init` nor `bootstrap` sets default
privileges, so a table no migration grants on is closed to it. Until migration
`0071` they did, and every real database gave the API DELETE on the ledger,
UPDATE on the audit trail and every school's rows through a partition.
`db/test/grants.test.mjs` prepares databases both ways and fails on any
privilege a migration did not grant.

## The worker

Long-running work — a payroll run that waits for an approval, a settlement
cycle — runs in a worker beside the API, from the same image with a different
command.

```bash
corepack pnpm --filter @campus-os/api worker
```

It boots the same application without an HTTP listener, so a workflow writes
through the same services, the same row level security and the same audit
event as a person doing it by hand. `docs/adr/0010-workflows-run-inside-the-api.md`
says why that rather than a machine token.

Nothing needs the worker to be running unless a workflow has been started; the
API refuses to start one with a 503 when the cluster is unreachable, rather
than accepting it and losing it.

## Signing in

Two ways in, one session. Parents use a phone and a one-time code; staff use an
email and a password. Both return an access token (fifteen minutes) and a
refresh token (sixty days, single use — each refresh revokes the one presented).

```bash
curl -X POST localhost:3000/v1/auth/otp/request   -H 'content-type: application/json'   -d '{"tenantSlug":"greenwood-public","phone":"+919876543210"}'
# the code is printed in the API log until the SMS provider lands (S2-OPS-03)
```

Every route requires a token unless it is marked `@Public()` — the guard is
global, so a new endpoint is protected by default rather than protected once
somebody remembers.

Sign-in failures are deliberately uninformative. An unknown number, an unknown
school, a wrong password and a wrong code all look the same, because anything
else turns this into a way to ask which children attend a school. Throttling is
the one exception: someone who is not attacking needs to know to wait.

Reasoning, and the rejected options, in `docs/adr/0004-authentication.md`.

## Permissions

Roles are school-authored, so permissions are rows, never `if (role === 'teacher')`.
A route declares what it needs:

```ts
@RequirePermission({ module: 'attendance', level: 'W', branchFrom: 'params', branchKey: 'branchId' })
```

`R`, `W`, `A` — read, write, approve — nested, so `A` implies the other two.
`N` is the absence of a row. The presets are
[`authz/default-matrix.json`](authz/default-matrix.json), transcribed from the
developer handoff; `corepack pnpm authz:sync` applies them to every school and
removes what the file no longer grants.

`role_permission` holds the matrix, one row per role and module.
`role_grant` says who holds which role and where. A check joins the two, in one
query, inside the request's tenant — so a revoked role stops working when it is
revoked rather than when the holder's next token is issued.

A `field_mask` on a permission hides fields rather than refusing records: a
class teacher opens a student and gets the student, without the medical and
counsellor notes. Reasoning in `docs/adr/0006-permissions-in-postgres.md`, which
supersedes `0005`.

Two questions, not one. The matrix answers *may this role touch attendance at
all*; `role_grant.scope` answers *whose attendance*:

```jsonc
{ "own_sections": true }   // a class teacher: the sections they are class teacher of
{ "class_ids": ["…"] }     // named classes, whoever teaches them
{ "own_children": true }   // a parent: the students they are a guardian of
{ "own_record": true }     // a pupil: the one student whose login this is
```

Guardianship and being the pupil are facts on rows the school keeps -
`student_guardian` and `student.user_id` - so they reach that child whatever
the role says. What the two keys do is stop the grant falling back to its
branch. Which modules either may touch is still the matrix: a parent and a
pupil read the LMS and write `learning_progress`, the cell that records
a lesson watched or a checkpoint sat, never `smart_lms`, which authors it.
A parent also writes `course_purchases`, the cell that starts buying a seat
on a course, and a pupil does not: only a guardian or staff starts a
purchase. A pupil writes `homework_submissions`, the cell that hands homework in, and a parent does not unless the school adds it to its parent role. That is the matrix too, not a test of who is asking. Likewise a
parent writes `fee_payments`, the cell that pays what is owed on one of
their own child's bills, and not `invoicing_payments`, the office's: they
read their children's bills and receipts with R there, and pay through a
route of their own whose invoice is walked back to the child it bills.

No scope means the whole branch, and no branch means the whole school — so the
narrowing has to be written down. Unknown keys are refused by a constraint,
because scope only ever narrows: a misspelled `own_section` would be ignored,
the grant would fall back to its branch, and a class teacher meant to see one
section would silently see the campus.

A route declares the row it acts on and the guard checks reach as well as
permission:

```ts
@RequirePermission({ module: 'attendance', level: 'W',
                     row: { kind: 'student', from: 'params', key: 'studentId' } })
```

Staff are reached by campus alone. `kind: 'staff'`, `'leave_request'` and
`'payroll_run'` walk the id back to a campus, and only a grant with no scope
covers one: the whole school, or its own branch. A grant narrowed to sections,
classes or children reaches no staff at all, including the person's own
record, because sections hold children and payroll is also where pay is set.
`ScopeService.staffScope` has the reasoning.

## The console

```bash
corepack pnpm --filter @campus-os/console dev     # http://localhost:5173
```

React and Vite, proxying `/v1` to the API so the browser stays on one origin
and no CORS configuration exists purely to make development work.

The shell comes from the design system's layout section, and the numbers are
not approximate: a 238px fixed ink rail, fluid content on a 24px gutter, and a
280–330px context column that drops below the main area under 1100px rather
than being squeezed. Every colour, radius and gap is a custom property from
`@campus-os/tokens` — there are no literals in `styles.css`, so a change to the
design system reaches the console without anyone editing it.

Components are `S1-WEB-02`, the five screen states `S1-WEB-03`, sign-in
`S1-WEB-04`. Until then the header renders against `src/dev-fixture.ts`, because
the API has no endpoint that answers what a header needs — that is `S1-API-11`.

## The careers portal

```bash
corepack pnpm platform:bootstrap   # once: the tenant product holdings are filed under
corepack pnpm seed:careers         # puts Greenwood on the network, with invented jobs
corepack pnpm authz:sync           # so the principal holds careers W
corepack pnpm --filter @campus-os/careers dev     # http://localhost:3400
```

The board is public and shows only published postings of schools holding the
Careers product right now. Candidates sign in beside the LMS, in the open learning
tenant, as the same person. A school reads an applicant from the application,
which holds what was sent, and can never read the profile. A sandbox school is
hidden from a production board. Reasoning in ADR-0026's last amendment and
migration `0267`.

## The mobile apps

```bash
corepack pnpm mobile:client       # the Dart API client, from contracts/openapi.json
cd apps/mobile && flutter run --flavor teacher --dart-define-from-file=env/dev.json
```

Flutter, outside pnpm and Turborepo with its own toolchain: one codebase,
three flavors (`parent`, `student`, `teacher`). The theme is generated from
`@campus-os/tokens` and committed; the API client is generated and not. Details
in [`apps/mobile/README.md`](apps/mobile/README.md).

## Reaching the database

There is one way, and it names a tenant:

```ts
await db.withCurrentTenant(async (client) => {
  const { rows } = await client.query('SELECT * FROM branch');
  return rows;          // only this school's branches, enforced by Postgres
});
```

`DatabaseService` offers no unscoped `query()`. Every call opens a transaction,
sets `app.tenant_id` for that transaction only, and every table has a row level
security policy keyed on it. Two properties follow, and both are tested:

**No tenant means no rows.** Not every row. A background job, a forgotten
middleware or a connection used outside a request sees nothing at all.

**The setting cannot outlive its transaction.** `set_config(..., true)` is
`SET LOCAL`, so a pooled connection never carries one request's tenant into the
next — the leak that only appears under load, when connections are reused.

The API connects as `campus_os_app`, which is neither a superuser nor the owner
of any table. Postgres exempts both from row level security, so connecting as
either would leave every policy in place and enforcing nothing.

The owner is the other half. A `SECURITY DEFINER` function — the admissions
and exam guards, the AI service's audit trigger, the three lookups that run
before a session — runs as the owner, and every table FORCEs row level
security. Locally the owner is the superuser `postgres` and bypasses that; on
RDS it is the master user, which does not. Migration `0072` gives the owner a
policy for exactly what those functions touch, scoped to the request's tenant
except for the three lookups, and `db/test/owner-not-superuser.test.mjs`
migrates as an owner with neither SUPERUSER nor BYPASSRLS and calls every one
of them. A new definer fails that file until it is added there. The same file
migrates its empty database 0001 to the latest as that owner, which is what a
fresh production database does: a migration that writes rows into a FORCEd
table lifts FORCE for those tables in its own transaction, as the migrator
does for `0042` (`LIFTS_FORCE` in `packages/migrate`).

Changing anything goes through `mutate`, which hands you an `audit` function you
have to call:

```ts
await db.mutate(async (client, audit) => {
  const { rows } = await client.query('UPDATE branch SET name = $1 ... RETURNING *', [name]);
  audit({ action: 'branch.renamed', entityType: 'branch', entityId: rows[0].id, before, after: rows[0] });
  return rows[0];
});
```

The audit row is written on the same connection, inside the same transaction,
before COMMIT. So a rejected audit event aborts the mutation with it, and a
mutation that records nothing throws rather than committing unexplained. There
is no ordering in which the change is durable and the record of it is missing.

`audit_event` is append-only — `campus_os_app` is granted SELECT and INSERT and
nothing else — and partitioned by month. `audit_event_ensure_partition(date)`
creates them ahead of time; anything landing in `audit_event_default` means that
maintenance stopped running, which is worth an alert. Every partition forces
row level security with a copy of its parent's policies (`0079`), because a
query that names a partition never consults the parent's: the ensure function
copies them onto each month it makes, and a migration that changes a
partitioned table's policies calls `app_secure_partitions(<parent>)`.

## Finding out what happened

Every request gets an id before anything else runs, and that id is the
OpenTelemetry trace id. It comes back on the response as `x-request-id`, it is
on every log line the request produced, and it is in `audit_event.request_id`
for every row it wrote. So a parent saying "my fee payment vanished" is one
value in three places rather than three separate searches:

```sql
SELECT * FROM audit_event WHERE request_id = '087dcb44ab5cffaaed89ca9dc99c8f1e';
```

```
filter requestId = "087dcb44ab5cffaaed89ca9dc99c8f1e"     -- CloudWatch Logs Insights
```

A caller may bring its own id and it is echoed back, which is what lets the
console attach one before the request leaves the browser. Anything that is not
128 characters of `[A-Za-z0-9._:-]` is replaced rather than trusted: the value
is written into a response header and into log lines, and a newline in it
forges a second log line.

Logs are JSON on stdout — one object per event, `LOG_FORMAT=pretty` in
development. The ECS task's awslogs driver is the whole of log shipping; there
is no agent. A line carries `requestId`, `traceId`, `tenantId` and `userId` and
never a name, a phone number, a request body or a query string. `?q=` on the
student list is somebody typing a child's name, so the access log records the
path without it.

Traces and error reporting are both real but export nowhere until told where:
set `OTEL_EXPORTER_OTLP_ENDPOINT` for a collector and `SENTRY_DSN` for Sentry,
and the API says which of them are on in its startup line. Neither is needed to
develop — the trace id exists either way, which is the half that correlates.
What Sentry would receive is deliberately narrow, and `scrub()` in
`services/api/src/observability/sentry.ts` is where that is decided and tested.

## The AI service

`services/ai` is the model gateway: FastAPI, Python 3.12, outside the pnpm
workspace. Everything a model produces lands in **`ai_proposal`**, with its
evidence, waiting for a named person. Nothing else.

```bash
cd services/ai
python -m venv .venv && .venv/Scripts/python -m pip install --require-hashes -r requirements-dev.txt
# (.venv/bin/python on Linux and macOS)

AI_SERVICE_TOKEN=local-ai-service-token \
AI_DATABASE_URL=postgresql://campus_os_ai:campus_os_ai_dev@127.0.0.1:5432/campus_os \
  .venv/Scripts/python -m ai_gateway          # http://127.0.0.1:8000/healthz

.venv/Scripts/python -m pytest                # the database tests skip without AI_TEST_*_URL
```

That rule is held by Postgres, not by the Python. The service connects as
`campus_os_ai`, which owns nothing, bypasses nothing, has no default privileges
and holds exactly SELECT and INSERT on `ai_proposal` (migration `0055`). Every
other table answers "permission denied"; `db/test/ai-proposal.test.mjs` walks
the whole catalogue to prove it, including tables written after it. The
service checks its own role on startup and refuses to run as the owner or as
`campus_os_app`.

| Who | May |
| --- | --- |
| `campus_os_ai` (the AI service) | read and file proposals in the tenant it names. Never update, delete, or touch another table. |
| `campus_os_app` (the API) | read proposals and set only the decision: `status`, `confirmed_*`, `rejected_*`, `decision_reason`, and - once, in the confirming transaction - `applied` (`0104`). Never insert one, delete one, or edit what the model said. |
| everybody, the owner included | nothing that changes a proposal's content or a decision already made - a trigger, not a grant |

Filing a proposal writes `ai_proposal.proposed` to `audit_event` (actor kind
`ai`) in the same transaction, by trigger, so the AI role needs no privilege on
the audit trail. A regenerate is a new proposal with `supersedes`; the trigger
marks the old one superseded, and only if nobody has decided it.

A human commits through the API - `PATCH /v1/ai/proposals/:id/confirm` (and`
`/reject`, with a reason), `S4-AI-02`, in `services/api/src/ai`. The caller needs
write on the module the proposal's kind commits into (exams_grading for an`
ocr` read, smart_lms for a `practice` set) and that module's reach. That holds
for the person who asked the model too: the teacher who scanned the answer
sheets may confirm the marks it read (owner decision G1, `S4-AI-08`). A support
session never decides. The payload is applied through
the owning module's own service, in one transaction with the decision and its
audit event. A retried confirm by the confirmer returns what was committed;
expired (`ai_proposal_ttl`, `0104`), stale or already-decided proposals are
refused. Kinds with no applier yet (risk, paper, route, nudge) are refused until
their items register one. The only model provider is a
deterministic fake labelled `fake/deterministic-1` on every row; production
refuses it.

The role exists from `docker/postgres/init` on a new data directory. On one
created before `0055`, the migration creates it without a login; give it one
with `bootstrap`, which is also how RDS gets it:

```bash
APP_DATABASE_PASSWORD=campus_os_dev AI_DATABASE_PASSWORD=campus_os_ai_dev \
  node --env-file=.env packages/migrate/dist/cli.js bootstrap
```

## Getting oriented

```bash
node scripts/backlog.mjs status     # where the build is, by slice
node scripts/backlog.mjs next       # what is unblocked right now
```

## The rule that keeps us on the path

Every branch is named for exactly one item in the registry, every PR title carries
that ID, and every squashed commit ends with an `Item:` trailer. CI rejects
anything that breaks the chain.

Nothing stores status. `backlog.mjs` derives it by reading commit trailers on
`main` and open branch names, so the report cannot drift from what actually
shipped. If an item reads as "not started", no code for it has landed —
regardless of what anyone remembers.

Work that fits no item means the plan needs an item, not that the branch needs
widening. Add it to `backlog/items.json` in its own PR first.

## Build order

| Slice | Weeks | What lands | Demo-able when |
| --- | --- | --- | --- |
| 1 · Tenant spine | 0–4 | Postgres + RLS, NestJS, OpenFGA, React shell, audit trail | A school exists, staff are invited, a week of attendance is marked |
| 2 · Money & records | 4–9 | Razorpay + UPI AutoPay, double-entry ledger, Temporal, certificates | One term billed and collected, receipts and a TC issued |
| 3 · Classroom & mobile | 9–15 | Flutter + PowerSync, Mux, chat, CP-SAT timetable | A term runs on phones with weak signal |
| 4 · AI, transport, marketplace | 15–22 | AI gateway, XGBoost + SHAP, OCR, EMQX + PostGIS, settlements | AI flags carry evidence, buses track live, a vendor is paid |

## Repository shape

```
apps/web/         React console — admin, teacher, group, platform, vendor
apps/public/      Next.js per-school sites
apps/mobile/      Flutter — parent, student, teacher
services/api/     NestJS, emits openapi.json
services/ai/      FastAPI, writes ai_proposal and nothing else
packages/tokens/  design system source of truth, consumed by web and Flutter
infra/            Terraform
backlog/          the work registry
scripts/          backlog tooling
docs/             plan of record
```

Directories appear as their slice-1 items land. `S1-INF-01` creates the monorepo
scaffold; `S3-MOB-01` created `apps/mobile`.
