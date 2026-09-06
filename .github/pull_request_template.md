<!-- Title must begin with the item ID, e.g.  S1-DAT-03 Row-level security policies -->

## What changed

<!-- One paragraph. What a reviewer needs to know before reading the diff. -->

## Traces to

<!-- The item this implements. If the work grew beyond it, add an item to
     backlog/items.json in a separate PR rather than widening this one. -->

- Item:
- Screen / contract in the handoff:

## Checklist

- [ ] Branch name and PR title both start with the item ID
- [ ] Every mutation writes an `audit_event` in the same transaction
- [ ] Tenant scope enforced and covered by a test
- [ ] Five screen states implemented (if this ships UI)
- [ ] Tests cover the failure path
- [ ] OpenAPI regenerated if the contract changed
- [ ] No new AI write path to a domain table

## How this was verified

<!-- Commands run, screens exercised, or the test that proves it. -->

---

Item: 
