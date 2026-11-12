# Operating rules for this repository

Campus OS ERP — a multi-tenant school ERP for the Indian market. Ten roles,
thirty screens, three Flutter apps, and an AI layer that proposes but never
commits.

**The team is one human developer and Claude.** There is no second reviewer and
no institutional memory. Claude loses all context between sessions, so this
repository is the memory. That is why the work registry exists and why the
traceability rules are not negotiable — they are the only thing carrying intent
from one session to the next.

## Before writing any code

```bash
node scripts/backlog.mjs status     # where the build actually is
node scripts/backlog.mjs next       # what is unblocked right now
node scripts/backlog.mjs show <ID>  # the item's scope, deps and notes
```

Never start work without an item ID in hand. If you cannot name the item, you do
not yet know what you are building.

**Adding an item? Take the next free number, and check it is free.** Two items
once shared `S1-API-06` for three merged pull requests, because a Map keeps the
last of a duplicated key and drops the first without a word. The tool now
refuses to load such a registry — but the cheapest place to catch it is before
writing it down.

## Rules that do not bend

1. **No pull requests: work lands on `main` directly.** The owner's standing
   instruction (2026-10-28, repeated 2026-11-02 after a session ignored it). An
   item is built on a branch named by `node scripts/backlog.mjs start <ID>`,
   squashed to one commit on top of the latest `origin/main`, and pushed with
   `git push origin HEAD:main`. Never `gh pr create`; never `--no-verify` or
   `--force`. If the push is refused because main moved, fetch, rebase, push.
2. **The commit message carries `Item: <ID>` on its own line.** That trailer
   is the only record that the item shipped: `status` reads it from main's
   history. A `Co-Authored-By` line after it is fine. After pushing, check
   `git log origin/main -1 --format=%B | grep -x "Item: <ID>"`.
3. **One item per commit.** If the work grows past the item's scope, stop and
   add a new item to `backlog/items.json` rather than widening the change.

   A newly found item is registered **in the same commit that builds it**: add
   it to `backlog/items.json`, re-render `BACKLOG.md`, then `start` it. A
   `META-<n>` commit is for changing the plan without building anything -
   parking, unparking, re-scoping, or registering work nobody is starting yet.
4. **Never use `--no-verify` or `--admin` to bypass a failing check.** The
   checks exist because nobody else is looking.

## Design non-negotiables

These come from the developer handoff and cannot be traded away for
convenience. Violating one is a bug even if the tests pass.

| Rule | What it means in code |
| --- | --- |
| Multi-tenant by row | Every table carries `tenant_id` and `branch_id`. Postgres RLS is the floor; a missing filter yields zero rows, never another school's data. |
| AI proposes, a human commits | The AI service writes `ai_proposal` and nothing else. There is no code path from a model to marks, money, or a student record. |
| Roles are school-authored | We ship presets; schools clone and tighten per module, with field-level read/write and class or branch scope. Permissions are rows on `role_grant`, never `if (role === 'teacher')`. |
| Offline-first mobile | Attendance, homework and chat queue locally with an idempotency key. Replays must be safe. |
| Money through escrow | Funds never rest with the platform. The aggregator splits at settlement. |
| Everything auditable | Every mutation writes `audit_event` in the same transaction. If the audit write fails, the mutation rolls back. |

## Definition of done

- Behaviour matches the screen or contract in the handoff documents
- Every mutation writes an `audit_event` in the same transaction
- Cross-tenant read returns zero rows, proven by a test
- All five screen states where the item ships UI: loading, empty, offline, error, no-permission
- Tests cover the failure path, not only the happy path
- OpenAPI regenerated and clients rebuilt if the contract changed

## Stack

TypeScript everywhere except the AI service. React console, Next.js public
sites, **Flutter** for the three mobile apps, NestJS API, FastAPI AI gateway,
PostgreSQL 16 in `ap-south-1`. Full reasoning and diagrams in
`docs/stack-blueprint.html`.

**Public web UI is Tailwind CSS + shadcn/ui** on the `@campus-os/tokens` colours,
light by default and never switched by `prefers-color-scheme` (ADR-0023).

**Animation is Framer Motion**, in the console and the public sites. Anything
that moves moves through it rather than through hand-rolled CSS transitions, so
motion is one vocabulary with one place to honour `prefers-reduced-motion` —
which matters here, because the design system's loading rule is that skeletons
mirror the final layout so nothing shifts when data lands.

**A button that opens a form opens a dialog**, never content expanding below
the page (owner, 2026-11-12: "we can't search whether it is opened or not
below the screen"). Use the dialog layout of the package dialogs in
`apps/console/src/platform/PlatformTenantsScreen.tsx` — header, a body that
scrolls inside, a fixed footer — so it fits one screen. A result shown once,
such as a new login's temporary password, may stay on the page.

Open decisions in `backlog/items.json` gate specific items, and `backlog.mjs`
warns when you start something one of them blocks. Do not quietly assume a
decision is settled — check `docs/adr/` for the ones that are, and why. The
rejected option is recorded deliberately, so it is not re-argued every session.

## The design documents

`docs/design/` holds the canvases the product is specified by. Open a `.dc.html`
in a browser; it renders standalone. The developer handoff is the one that
settles arguments: non-negotiables, the screen map, entity shapes, the
permission matrix and the open questions.

`docs/design/README.md` also records **where this code and the handoff
disagree**. Everything in that table was built while the documents were missing.
Read it before extending anything it names — and when you fix one, delete the
row rather than leaving a description of a problem that no longer exists.

## Work blocked by the outside world

Some items cannot be built yet for reasons that have nothing to do with code —
no cloud account, no vendor contract, a decision someone else owns. Those are
marked `parked` in the registry with a reason and an unpark condition. `next`
lists them separately so they stay visible, and `start` refuses them.

Unparking is a plan change: remove `parked` in a META PR. Do not `--force` past
it, and do not let a parked item silently gate work that does not actually need
it — check whether the dependency is real first. `S1-DAT-01` was gated on
Terraform for no better reason than habit, and that one edge held 92 items.

## When something is wrong with the plan

Say so. The registry, the blueprint and the handoff are all editable, and a
plan that no longer matches reality is worse than no plan. Change it in a `META`
PR with the reasoning written down — not by drifting away from it in silence.
