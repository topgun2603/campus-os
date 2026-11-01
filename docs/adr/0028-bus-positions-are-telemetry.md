# 28. Bus positions are telemetry: trips are audited, fixes are not

Date: 2026-10-31 · Status: accepted · Item: S4-TRA-02

## Context

The tracker is the crew's phone or iPad (ADR-0026). While a trip runs it
sends a fix every few seconds: a school with twenty buses on two runs a day
sends tens of thousands a day, and most of them while a dead zone holds them
back and then releases them in a batch.

CLAUDE.md says every mutation writes `audit_event` in the same transaction,
and `DatabaseService.mutate` refuses one that does not. The audit log exists
so that a change to a record - a mark, a fee, where a child is assigned - can
be traced to a person. A fix changes no record. It is a reading from a sensor.

There is one precedent. Watch progress (0034) writes through `withTenant`
without an audit event, because nineteen hundred children watching video
would write millions of audit rows nobody reads.

## Decision

**1. Starting and ending a trip are audited mutations.** `transport.trip_started`
and `transport.trip_ended` go through `mutate` like any other change. The End
event carries how many positions the trip shared, so the audit log answers
"was this bus tracked, by whom, from when to when" without holding the fixes.

**2. Fixes are written through `withTenant`, with no audit event each.** This
is the second exception after 0034. In place of an audit row, each fix keeps
`recorded_at` (the phone's time), `received_at` (ours) and `sent_by_label`
(whose session sent it), and it belongs to a trip whose start and end are
audited.

**3. A fix exists only inside a trip.** The API drops a fix from before Start
or more than a minute after End, and a trigger in 0208 refuses one that gets
past it. Without a running trip, the live view has no position at all, so a
driver's phone after work says nothing about the driver.

**4. The newest fix lives in Redis; the history lives in Postgres.** With
`REDIS_URL` set, the newest fix per route is a hash entry and a geo-set member,
keyed by school, and every fix is published on the route's channel so a parent
streaming from one API task hears a phone that posted to another. Without it,
the same happens in one process, and startup says so, as chat does. A lost
Redis costs the live map a few seconds, never a record: the live view falls
back to the newest row.

**5. Streams are server-sent events, written by hand.** An `@Sse` handler has
answered 200 before an async permission check can refuse, so a 403 would
arrive as an event inside a stream. The two stream endpoints check first,
then open the stream. A stream closes after 30 minutes and the client
reconnects, which asks again who it is.

## Rejected

- **An audit event per fix, or per batch.** One per fix is the 0034 problem at
  a higher rate. One per batch records when a phone found signal, not anything
  a person did, and still runs to thousands of rows a day per school.
- **Positions in Redis only.** S4-TRA-04 (safety signals) and a parent's "was
  the bus late on the 3rd?" need history. Ninety days in Postgres, under the
  same horizon and delete guard as boardings (ADR-0019), is what a school can
  defend.
- **WebSockets beside chat's.** A live map only listens. SSE is one-way, works
  through the existing HTTP stack and proxies, and the Flutter and browser
  clients read it with a plain request.
- **EMQX (the item's original title).** Re-scoped by ADR-0026: phones post over
  HTTPS. A broker returns if a school brings GPS devices that speak MQTT.

## Consequences

- `transport_purge_expired()` now removes positions and trips past the horizon
  as well. A scheduled job still has to call it per school, nightly.
- Redis keys and channels are under `TRANSPORT_LIVE_REDIS_KEY`
  (default `ai-school:transport`), then the school's id.
