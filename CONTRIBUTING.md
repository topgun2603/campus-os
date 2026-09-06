# How we work

One item, one branch, one PR. Nothing reaches `main` that does not trace back to
an item in [`backlog/items.json`](backlog/items.json). That registry is the plan;
git is the record; CI refuses anything that breaks the link between them.

The team is one developer and Claude. That makes this discipline more important
rather than less: Claude starts every session with no memory of the last one, so
the registry and the commit trailers are the only thing carrying intent forward.
Operating rules for AI sessions live in [`CLAUDE.md`](CLAUDE.md).

## The loop

```bash
node scripts/backlog.mjs status        # where the build actually is
node scripts/backlog.mjs next          # what is unblocked right now
node scripts/backlog.mjs show S1-DAT-03
node scripts/backlog.mjs start S1-DAT-03   # creates the branch, correctly named
# ...work...
git commit -m "Row-level security policies for tenant isolation" -m "Item: S1-DAT-03"
gh pr create --fill --base main
```

## First, once per clone

```bash
git config core.hooksPath .githooks
```

Branch protection needs GitHub Pro on a private repo, so `main` is guarded
client-side instead. The hook refuses a direct push to `main` and any branch
that is not named for an item.

## Branch names

```
<ITEM-ID>-<short-slug>

S1-DAT-03-rls-tenant-policies
S3-MOB-04-offline-outbox-idempotency
S4-AI-02-proposal-confirm-endpoint
META-01-process-guards
```

Two kinds of ID:

| Prefix | For | Must exist in the registry |
| --- | --- | --- |
| `S1`–`S4` | Product work | Yes |
| `META` | Repo, CI, tooling, registry changes | No |

`META` exists so process work has an honest home. Reach for it when the change
is about how we build, not what we build — and never to smuggle product work
past the registry.

`backlog.mjs start` generates this for you. Do not hand-name branches: the ID
prefix is what CI, the status report and the PR check all key off.

## Commits

The **last line of the PR body** must carry the trailer:

```
Item: S1-DAT-03
```

We squash-merge, so the PR title and body become the commit message. That trailer
is how `backlog.mjs status` knows an item has landed. No trailer, no credit — the
item will still read as "not started" no matter how much code shipped.

## Pull requests

- Title begins with the item ID: `S1-DAT-03 Row-level security policies for tenant isolation`
- Base branch is always `main`. No long-lived integration branches.
- CI must be green: lint, typecheck, tests, and the traceability check.
- Squash merge only. Delete the branch on merge.

```bash
gh pr create --fill --base main
gh pr merge --squash --delete-branch      # once checks pass
```

### Reviewing, with a team of one

There is no second human to approve anything, so the PR is not a gate someone
else opens — it is the moment you read your own diff as a stranger would, and
the moment CI checks the work traces to the plan. Both still earn their keep.

Ask Claude to review the branch before merging. A second reader that has not
been staring at the problem for two hours catches things, and it is the only
second reader available.

Never merge with `--admin` or push with `--no-verify`. Those flags exist to
overrule a team; with a team of one they only overrule your earlier judgement,
which was better rested.

## When the work does not fit an item

This is the part that matters. If you are about to write code that no item
describes, **stop and add the item first** — that is the whole mechanism.

```bash
# edit backlog/items.json, add the item with a new sequential ID
node scripts/backlog.mjs render     # regenerates BACKLOG.md
git commit -m "Add S2-API-06 for refund handling" -m "Item: META-02"
```

Registry changes go through a PR like anything else, so scope growth is visible
and reviewed rather than discovered three weeks later.

## Definition of done

An item is done when all of the following are true:

- [ ] Behaviour matches the screen or contract in the handoff documents
- [ ] Every mutation writes an `audit_event` in the same transaction
- [ ] Tenant scope enforced — a cross-tenant read returns zero rows, verified by a test
- [ ] All five screen states implemented where the item ships UI: loading, empty, offline, error, no-permission
- [ ] Tests cover the failure path, not only the happy path
- [ ] OpenAPI spec regenerated and clients rebuilt if the contract changed
- [ ] No new AI write path to a domain table

## Gating decisions

Six decisions in `backlog/items.json` block specific items. `backlog.mjs` will
warn when you start something a decision gates. Resolving one is a registry PR:
set `"resolved": true` and record what was chosen and why.
