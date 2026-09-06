# 0001 · NestJS over Django for the API

**Status** Accepted · resolves `DEC-01`
**Date** 2026-09-06
**Affects** all `API` items, `S1-INF-01`, the monorepo shape, and the job runner

## Context

The API serves ten roles across thirty screens, with a permission model the
schools author themselves, row-level tenant isolation, and an audit event on
every mutation. Two candidates were considered seriously.

The team is one developer plus Claude. That makes framework leverage matter
more than it would on a team — nobody is available to absorb work the framework
does not do for you.

## Decision

**NestJS with TypeScript.**

## Why, and what it cost to say no to Django

Django was the stronger recommendation on paper, and this ADR exists so that
conclusion is not rediscovered and re-argued later.

Django would have given us, for free:

- a working CRUD backoffice over 40+ entities, immediately
- best-in-class migrations for a large relational schema
- Celery, which is more proven than BullMQ for payroll and settlement runs
- one language shared with the AI service, and therefore one schema definition

It was rejected on a single ground that outweighs all of the above: **the
developer is materially faster in TypeScript than in Python.** With a team of
one, a framework you can debug at speed beats a framework with better batteries.
Learning Django while building 103 items would cost more than the batteries save.

The usual argument *for* NestJS — sharing types directly between the API and the
React console — was **not** a factor, and should not be cited later as if it
were. Flutter already forces an OpenAPI codegen step; the TypeScript client is
generated from the same spec as the Dart one. That advantage is largely
illusory in this architecture.

## Consequences

### We now owe two things Django would have given us

1. **An internal ops console.** There is no admin. The moment slice 1 ships real
   data, support and data-fix work needs a surface. Tracked as `S2-WEB-06`,
   added by this decision rather than discovered later.
2. **The schema is defined twice** — TypeScript for the API, Python for the AI
   service. This is tolerable only because the AI service's write surface is a
   single table, `ai_proposal`. If that surface ever widens, revisit this ADR.

### The data layer is now constrained

Row-level security requires per-connection session state
(`SET LOCAL app.tenant_id`) held for the life of a request. Prisma's default
pooling does not hold connection state reliably across queries; making it work
means wrapping every query in an interactive transaction, at real cost to both
ergonomics and throughput.

**Use Drizzle or Kysely over node-postgres**, where a pooled client can be
checked out, scoped, and released explicitly. Prisma is ruled out by a
non-negotiable, not by taste.

### Registry changes

| Was | Now |
| --- | --- |
| BullMQ or Celery, undecided | BullMQ, with Temporal for payroll and settlement |
| `services/api` language open | TypeScript, inside the pnpm workspace |
| `S1-DAT-*` ORM open | Drizzle or Kysely — not Prisma |

## Revisit if

- The AI service needs write access beyond `ai_proposal`
- A second backend developer joins who is Python-first
- Internal ops tooling grows past roughly three screens, at which point the cost
  of having no admin is being paid in full
