"""Which Claude model a piece of work runs on. S4-AI-04, S4-API-03.

The school chooses a tier for the paid add-on (ADR 0016, ADR 0017):
``haiku``, ``sonnet``, ``opus`` or ``auto``. No choice is Sonnet. The fixed
tiers name one model for everything. ``auto`` is the rule below, and this
module is the only place it is written.

**auto: the cheapest tier that fits the task, escalating only on doubt.**

The ladder, cheapest first, is Haiku, Sonnet, Opus. Each kind of work has a
*floor*: the cheapest rung that does that work well enough to be worth
reviewing at all.

=================  =======  ====================================================
Work               Floor    Why
=================  =======  ====================================================
``paper``          Sonnet   Writing new questions to a blueprint's marks and
                            difficulty is generation, not transcription. Haiku's
                            drafts would cost a teacher more review time than
                            the saving. (ADR 0016: "for a paper, Sonnet".)
``answer_sheet``   Haiku    Reading handwriting is mostly transcription; most
                            pages are clear. (ADR 0017.)
``notes``          Haiku    Notes restate the lesson's own content, organised:
                            summarising given text, not inventing. (S4-AI-07.)
``quiz``           Sonnet   Writing questions, a correct answer and plausible
                            wrong options is generation, for paper's reason.
                            Every question is still a bank draft a teacher
                            approves. (S4-AI-07.)
``pupil_reading``  Sonnet   Weighing a child's figures against each other and
                            writing what they mean, for a teacher and then a
                            family, is judgement and writing, not restating.
                            Haiku's readings would cost the approving teacher
                            more rewriting than the saving. Never escalates:
                            one call, validated. (S4-AI-11.)
=================  =======  ====================================================

A task starts at its floor. It goes up one rung per *escalation*, and never
past Opus:

* escalation 0 - the first attempt, at the floor;
* escalation 1 - the floor's answer was unsure (for a sheet: a page the
  model marks as low-confidence);
* escalation 2 - still unclear after that, or a long answer (a sheet's
  page the second rung could not settle).

Who decides that an answer was "unsure" is the caller that has the answer:
the sheet-reading pipeline (S4-AI-05) passes the escalation it reached. The
thresholds for "unsure" and "long" are set by the bake-off ADR 0017 calls for,
not here. Paper drafting never escalates: one call fills the gaps, and its
output is validated, not graded for confidence.

A fixed tier ignores escalation: a school that chose Haiku is never moved to
Opus, because the school chose what it is willing to pay for. A work kind not
in the table runs at Sonnet under ``auto`` - the default tier - until it is
added here on purpose.
"""

from __future__ import annotations

from typing import Final, Literal

Tier = Literal["haiku", "sonnet", "opus", "auto"]

#: The add-on's tiers and the exact model each names. The API's copy
#: (services/api/src/ai-addon/ai-addon.dto.ts, TIER_MODELS) is checked
#: against this one by claude-addon-api.test.mjs.
TIERS: Final[dict[str, str]] = {
    "haiku": "claude-haiku-5-5",
    "sonnet": "claude-sonnet-5-5",
    "opus": "claude-opus-5-5",
}
DEFAULT_TIER: Final = "sonnet"

#: Cheapest first.
LADDER: Final[tuple[str, ...]] = ("haiku", "sonnet", "opus")

#: The cheapest rung that fits each kind of work, under ``auto``.
AUTO_FLOOR: Final[dict[str, str]] = {
    "paper": "sonnet",
    "answer_sheet": "haiku",
    "notes": "haiku",
    "quiz": "sonnet",
    "pupil_reading": "sonnet",
}

#: The Message Batches API's discount: half the list price (S4-AI-10, S4-AI-11).
BATCH_DISCOUNT: Final = 0.5

#: List price, US dollars per million tokens (input, output), from the
#: claude-api reference (2026-10). Haiku's is the under-100K-prompt rate.
PRICES_PER_MTOK: Final[dict[str, tuple[float, float]]] = {
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-opus-5-5": (4.00, 20.00),
}


def tier_for(chosen: str | None, work: str, escalation: int = 0) -> str:
    """The rung a task runs on: the school's fixed tier, or auto's rule."""
    if escalation < 0:
        raise ValueError("escalation counts up from 0")
    if chosen in TIERS:
        return chosen
    if chosen == "auto":
        floor = AUTO_FLOOR.get(work, DEFAULT_TIER)
        rung = min(LADDER.index(floor) + escalation, len(LADDER) - 1)
        return LADDER[rung]
    # None (never chosen), or a value the database's CHECK would not hold.
    return DEFAULT_TIER


def model_for(chosen: str | None, work: str = "paper", escalation: int = 0) -> str:
    """The exact model id for a task."""
    return TIERS[tier_for(chosen, work, escalation)]


def cost_usd(model: str, input_tokens: int, output_tokens: int) -> float | None:
    price = PRICES_PER_MTOK.get(model)
    if price is None:
        return None
    return round((input_tokens * price[0] + output_tokens * price[1]) / 1_000_000, 6)


def batch_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float | None:
    """What a call through the Message Batches API costs: the list price, halved."""
    full = cost_usd(model, input_tokens, output_tokens)
    return None if full is None else round(full * BATCH_DISCOUNT, 6)
