# Architecture decision records

One file per decision that would be expensive to reverse. They exist because
Claude starts every session with no memory of the last one — without a written
record, the same debate reopens every few weeks and the answer drifts.

An ADR is worth writing when the decision:

- shapes more than one slice, or
- rules out an option someone will reasonably suggest again, or
- creates work or risk that is not obvious from the code

Record the option you rejected and why. A decision without its alternative
reads as an assumption, and assumptions get quietly overturned.

Numbering is sequential and permanent. Superseding an ADR means writing a new
one that says so — never editing the old one.

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-api-framework.md) | NestJS over Django for the API | Accepted |
