# 10. Workflow activities call the application's own services

Date: 2026-09-18 · Status: accepted · Item: S2-OPS-01

## Context

`S2-OPS-01` is the first Temporal workflow, so it brings the runtime with it:
a dev cluster in `compose.yaml` and a worker process. The question that shapes
every workflow after it is how an activity reaches the database.

A workflow that drafts a month of payslips has to open a payroll run, add a
payslip per employee, read a status and mark a run paid. All four of those
already exist as `StaffService` methods behind HTTP endpoints, and all four
have to write an `audit_event` in the same transaction, be confined by row
level security, and be refused by the same constraints.

Two ways to get there, and they differ in more than plumbing.

## Decision

**The worker boots the same Nest application and calls the same services.**
`NestFactory.createApplicationContext(AppModule)` wires every provider and
listens on no port. The activities are handed the real `DatabaseService` and
the real `StaffService`, and each one runs inside `runInTenantContext(...)` -
which is the same mechanism a request uses, established by the activity
instead of by middleware.

Three things follow, and they are the reason:

**There is no privileged path to the database.** The workflow is confined by
row level security exactly as a request is. There is no `db.query()` for
background work, because there is no `db.query()` at all.

**The audit trail stays one trail.** A run opened by the workflow is the same
row, written by the same code, with the same audit event, as a run opened by a
clerk. `actor_label` is "Payroll workflow" and `actor_kind` comes out as
`system`, because there is no user - which is true, and is what the record
should say. "Who opened this run" has one answer rather than one per code
path.

**No second credential.** A worker calling the HTTP API would need a token
that can run payroll: minted by us, stored somewhere, rotated by somebody,
and able to do everything a bursar can. That token would be the most valuable
secret in the system, and it would exist only so that a process could talk to
itself.

**The worker is a separate process, from the same image.** A different
command, not a thread inside the API. The two have opposite lifetimes: the API
answers in milliseconds and restarts on every deploy, while a payroll run
lives for a month. Running the worker inside the API would let a deploy
interrupt exactly the work that is meant to survive one.

## Consequences

- **Workflow code stays clean of all of this.** It runs in a deterministic
  sandbox that is replayed after any crash, so it may not touch the database,
  the clock, or the network. It names its activities through an interface
  declared in a shared file rather than by importing the module that
  implements them - a type-only import into the sandbox is one refactor away
  from becoming a real one, and dragging Nest into an isolate fails
  obscurely.
- **A workflow can be slower to start than a request.** Booting an
  application context takes seconds. It happens once per worker, not once per
  activity.
- **Approval is not signalled to the workflow; the workflow polls for it.**
  Approving a payroll run is the existing endpoint writing the existing row,
  and it must keep working on a day when the workflow engine does not. A
  signal would make approving payroll depend on Temporal being reachable, and
  that trade is the wrong way round. The cost is that a run is marked paid up
  to an hour after approval.
- **The local stack gains a service.** Temporal's `auto-setup` image against
  the Postgres that is already there, creating two databases of its own. CI
  starts it with the rest of the stack.
- **`S2-OPS-02` and every slice 4 workflow follow this shape.** If one of them
  ever needs to be a genuinely separate deployable - a different scaling
  profile, a different security boundary - that is the point to revisit this,
  and the change would be to give the worker an HTTP client and a token after
  all.

## Rejected

**The worker calls the HTTP API with a machine token.** The conventional
answer, and the one to reach for if the worker were a different team's
service. Rejected because it buys separation this codebase does not want and
costs a payroll-capable credential, a second serialisation of every payload,
and a network hop between two processes built from the same image. It also
makes the audit trail worse rather than better: the run would be attributed
to whatever the token is called.

**Activities issue their own SQL.** Tempting, and it is how background jobs
usually end up written. Rejected because it duplicates every rule in
`StaffService` - the 409 on a second run for a month, the seal on a paid run,
the audit event - and duplicated rules diverge. The first divergence would be
a workflow-drafted run that a person cannot edit, or one with no audit event
behind it.

**A separate `services/worker` package.** It would need the API's services
anyway, either by importing its internals across a package boundary or by
duplicating them. One package, two entrypoints, one image.
