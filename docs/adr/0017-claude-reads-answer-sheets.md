# 17. Claude reads scanned answer sheets, as a paid add-on, and the school chooses the model

Date: 2026-10-28 · Status: accepted · Item: META-71 (closes DEC-05) · Decided by: the owner (2026-10-27, with G1 and G3 on 2026-10-28)

## Context

DEC-05 asked which OCR vendor survives a bake-off on real answer sheets. The
registry assumed Google Document AI. `S4-AI-05` (the OCR pipeline and the
teacher review queue) was blocked on it. [ADR-0016](0016-claude-paper-drafting.md)
had already made Claude a paid add-on with a per-school model choice for paper
drafting, and built `ai_addon_setting`; the question was whether reading
sheets should be a second, separate vendor relationship or the same one.

## Decision

**1. Claude reads the scanned answer sheets.** No separate OCR vendor.
The model's output is an `ai_proposal` like any other: it proposes, a human
commits.

**2. It is a paid add-on, and the school chooses the model.** It uses the same
switch as paper drafting (`ai_addon_setting`, written by `S4-API-03`), with the
same tiers:

| Tier | Behaviour |
| --- | --- |
| `haiku` | Haiku reads every page. Cheapest. |
| `sonnet` | Sonnet reads every page. |
| `opus` | Opus reads every page. Best quality. |
| `auto` | Haiku reads every page; unsure pages go to Sonnet; pages still unclear, or long answers, go to Opus. The recommended default. |

**3. No setting means not bought** (owner G3, the default built in ADR-0016).
A school with no add-on row gets no reading; it is not silently given Sonnet.

**4. The teacher who requested a reading may confirm it** (owner G1). The
teacher who scanned the sheets may review and confirm the marks the AI read.
A person still checks every mark before it counts; what changed is that the
requester is not barred from being that person (`S4-AI-08`).

**5. Prices are set after a bake-off, not before.** Each tier is its own add-on
price, set after a trial on about 50 real anonymised sheets in English and
Hindi, measuring accuracy, the escalation rate and the cost per page. The
bake-off now chooses prices and the `auto` thresholds, not a vendor.

### Rough cost to us

Per student per year, assuming about 190,000 pages a year per 1,000 students
and the batch API. These are estimates to size the price, not quotes.

| Tier | Per student per year |
| --- | --- |
| Haiku | about ₹5 |
| Sonnet | about ₹100 |
| Opus | about ₹200 to ₹320 |
| Auto | about ₹20 to ₹40 |

## Rejected

- **A separate OCR vendor bake-off (Google Document AI and others).** The
  original assumption. Rejected because it adds a second vendor, a second
  contract, a second data-processing agreement and a second bill, for a task
  Claude can do, and because the add-on, the model setting, the proposal path
  and the cost recording (`input_tokens`, `output_tokens`, `cost_usd`) already
  exist from ADR-0016. A dedicated OCR engine may still be cheaper per page on
  clean print; if the bake-off shows `auto` cannot reach the accuracy needed,
  that is a new ADR that supersedes this one, not an assumption to drift to.
- **One model for every school.** Rejected: the cost spread is about sixty
  times between Haiku and Opus, schools differ in handwriting and in what they
  will pay, and the owner wants the school to choose.
- **On by default for every school** (the other reading of "default to
  Sonnet"). Rejected under G3: it would bill schools that never agreed.
- **Barring the requester from confirming** (the earlier S4-AI-02 rule).
  Rejected under G1: the teacher who scanned the sheets is the person best
  placed to check them, and a school with one marker could not use the feature.

## Consequences

- `S4-AI-05` is unblocked. It builds the review queue as the primary flow, and
  records the model's confidence and the page image beside each proposed mark.
  The design README's open row ("who owns OCR liability when a teacher confirms
  a wrong score") is answered by that: the confirming teacher is the record of
  decision, and the confidence and image are stored so the decision can be
  reviewed.
- Pupils' handwriting and marks are children's data sent to a model, unlike
  paper drafting. The school is the fiduciary and the platform the processor
  under [ADR-0018](0018-consent-for-childrens-data.md); the add-on's terms are
  where the school accepts that.
- Every reading records its model, tokens and cost, so the per-school bill and
  the bake-off's cost-per-page are measurable from production rows.
- Prices and the `auto` escalation thresholds are still to be set from the
  bake-off. Nothing here fixes a rupee amount.
