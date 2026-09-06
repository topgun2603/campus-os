# 5. Permissions in OpenFGA, role assignment in Postgres

Date: 2026-09-06 · **Status: superseded by [ADR-0006](0006-permissions-in-postgres.md)** · Item: S1-API-03

> Kept because the reasoning is still the reasoning, and because the thing it
> got wrong is instructive: it was written from a summary of a handoff that was
> not yet in this repository, and it read a rule requiring permissions to be
> *data* as a rule requiring a graph engine.

## Context

`CLAUDE.md` lists "roles are school-authored" as a design non-negotiable:
permissions are data in OpenFGA, never `if (role === 'teacher')`. `S1-DAT-01`
took that seriously enough that `role` has no permissions column at all.

The handoff describes the shape: N/R/W/A per module, with class or branch scope.
So there are two questions to answer, and they are not the same question:

- May this role touch this module at all?
- Is this particular row theirs — this class, this child, this campus?

## Decisions

**Three types and no more: `user`, `role`, `module`.** A module is a part of the
product a school can grant access to, named `module:<tenantId>/<key>` so one
school's attendance is a different object from another's and no relationship can
span them.

**The levels nest in the model, not in the matrix.** `approver` implies `writer`
implies `reader`, so a cell says the highest level once. A matrix that has to
list all three eventually lists two.

**Who holds which role stays in Postgres and is never copied.** `role_grant` is
written in the same transaction as its audit event. Copying it into OpenFGA
would be a dual write with no transaction across the two systems, and they would
disagree the first time half of it failed — silently, in the direction of
granting access. Instead the access token carries the role keys, and each Check
supplies them as **contextual tuples**. What OpenFGA holds is only the part that
is genuinely a graph and genuinely school-authored: which roles reach which
modules.

**Branch scope comes from the token, not from OpenFGA.** `role_grant` already
records it — a grant with no branch means the whole school — and it is resolved
once at sign-in into a `branches` claim. Modelling campuses as objects would
mean syncing every branch into OpenFGA for a check the token can already answer.

**Checks fail closed.** Any error — OpenFGA down, no store, a malformed model —
denies. An authorization service that grants access when it cannot reach its
authority is worse than one that is absent, because it looks like it is working.

**Routes declare what they need, and the guard is global.** A permission check
written inside a handler is invisible from the route table, and the one that is
missing looks exactly like the ones that are there.

## Consequences

- **Claims go stale for at most fifteen minutes.** Roles and branches are
  resolved at sign-in, so a revoked role takes effect on the next access token.
  That is the price of not querying `role_grant` on every request; the access
  token's lifetime is what bounds it.
- **The store is found by name, not configured by id.** One less value to keep
  in step across development, CI and every deployment.
- **`pnpm fga:sync` is idempotent and removes as well as adds.** A sync that
  only added would leave a withdrawn permission in place, invisible in the file
  that is supposed to describe it.
- **The matrix in this repository is a default, not a law.** When a school can
  edit its own, the item that builds that must record which schools have
  diverged, or a later sync will quietly undo their work.
- **Row-level scope is not here.** A class teacher may write attendance — for
  their own class; a parent may read fees — their own child's. That needs the
  tables holding classes and guardianship, which arrive in `S1-DAT-02`. Split
  out as `S1-API-06` rather than widening this item.
- **The cells are the weakest part of this change.** The mechanism is settled;
  the particular grants in `authz/default-matrix.json` were reconstructed and
  need checking against the handoff. Every one is a line in a JSON file, so
  correcting them is an edit and a sync, not a code change.

## Rejected

**A permissions column on `role`, or a policy table in Postgres.** One less
service, one less network hop, and everything in one transaction. It also makes
"which roles can approve a fee concession at this branch" a recursive query
someone will eventually write as a loop, and puts us on the path to
`if (role.key === …)`. The non-negotiable exists because that path is easy.

**Storing user-to-role tuples in OpenFGA too.** The obvious way to use it, and
it would make checks self-contained. It also creates a dual write across two
systems with no shared transaction, on the data that decides who can do what.
Contextual tuples remove the problem rather than managing it.

**Casbin, or a hand-rolled policy engine.** Casbin is simpler to deploy and
would cover the module matrix well. It handles the relationship questions coming
in `S1-API-06` — this child's guardian, this class's teacher — much less well,
and those are the ones this product actually turns on.
