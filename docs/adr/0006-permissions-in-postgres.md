# 6. Permissions are columns on role_grant

Date: 2026-09-06 · Status: accepted · Item: S1-API-09
**Supersedes [ADR-0005](0005-authorization.md).**

## Context

`ADR-0005` put permissions in OpenFGA. It was written before the developer
handoff was in this repository, from a summary of it. The handoff arrived the
same day and models permissions differently: `role_grant` carries `module`,
`level enum(N|R|W|A)`, `scope jsonb(class|branch|all)` and `field_mask jsonb`,
with the note *"the permission designer writes rows here; every API check reads
them."*

Both designs cannot be true, and `S1-DAT-02` needs `field_mask` next.

## Decision

**Permissions are columns on `role_grant`, in Postgres. OpenFGA is removed.**

Four reasons, in the order they actually weigh.

**The non-negotiable never required a graph engine.** `CLAUDE.md` read
*"permissions are data in OpenFGA"* — but that sentence was written here, from a
summary. The handoff says: *"We ship presets. Schools clone and tighten per
module, with field-level read/write and class or branch scope."* It requires
permissions to be **data a school edits**. A row satisfies that completely. The
rule was followed by adding a service it never asked for.

**`field_mask` is the test that settles it.** "Show this role the student record
without the medical and counsellor notes" is a jsonb column and a filter in
Postgres. In OpenFGA it means modelling every gated field as an object, or
reaching for conditions — fighting the tool to express what a column states
plainly. Field-level access is not a relationship question.

**A permission change in OpenFGA emitted no `audit_event`.** It could not: a
different system, no shared transaction. "Everything is auditable" is a design
non-negotiable, and under `ADR-0005` the single most security-sensitive change in
the product — who may approve money — was the one change not audited. In
Postgres it goes through `mutate()` and is audited by construction. This was a
live defect, not a trade-off.

**Availability.** Checks fail closed, correctly, which also means that when
OpenFGA is down nobody can do anything at all. That is a second service to run,
monitor, keep up, and pay for, in a product with one developer.

## Consequences

- **The guard interface does not change.** `@RequirePermission({ module, level })`,
  the global deny-by-default guard, and the branch check from the token claim all
  survive. `FgaService` becomes a query. That is why this is a day's work rather
  than a rewrite.
- **One transaction.** Granting a role, changing a permission and recording why
  all commit or roll back together, with row level security applying to
  permission rows exactly as it does to everything else.
- **Scope becomes expressible.** `scope jsonb(class|branch|all)` is what
  `S1-API-06` needs for "this class teacher's own class". Under `ADR-0005` that
  meant syncing classes into a second store.
- **OpenFGA leaves `compose.yaml`,** and never enters Terraform, the deploy, or
  the on-call surface.
- **We give up genuine relationship modelling.** If this product ever needs
  arbitrary-depth delegation — groups within groups within groups, the problem
  Zanzibar exists for — this decision will need revisiting. A school is three
  levels deep: tenant, branch, class. That is a join.

## Rejected

**Keeping OpenFGA.** Losing a day of work is a bad reason to keep a service, and
`S1-DAT-02`, `S1-API-06` and every endpoint after them would be built against the
wrong seam. Later is when this gets expensive.

**Both — OpenFGA for module access, columns for field masks.** The worst option
available: two systems, two mental models, and the dual-write problem
`ADR-0005` existed to avoid, now with a second source of truth for the same
question.

**Firebase / Firestore.** Considered and rejected the same day. A third
datastore holding authorization data next to Postgres, with the same dual-write
problem and worse; its security-rules strength protects client-direct access,
which this product does not have — clients reach the database only through the
API.
