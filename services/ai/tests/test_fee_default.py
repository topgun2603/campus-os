"""The fee-default baseline: what it reads, what it scores, what it recommends.

The claims:

* **The feature list is pinned**, and none of it is a protected attribute. An
  input naming caste, religion, gender or the like - at any depth - is refused.
* **Every point is explained**: the evidence weights add up to the score.
* **Part payments are not held against a family** (owner decision D32).
* **No history** is scored on the bill alone, and says it is less certain.
* **A guardian with every channel off** gets no channel, not an invented one.
* **It is deterministic**, so a retried request files the same proposal.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from ai_gateway.contract import Kind, ProposalRequest
from ai_gateway.fee_default import (
    BILL_FEATURES,
    CHANNEL_FACTS,
    HISTORY_FEATURES,
    PROTECTED,
    Bill,
    ChannelFacts,
    FeeDefaultBaseline,
    FeeDefaultInputs,
    History,
    ModelInputError,
)
from ai_gateway.main import create_app
from ai_gateway.models import provider_for
from tests.conftest import MemoryStore, make_settings

pytestmark = pytest.mark.anyio

GUARDIAN = "0190a6f0-0000-7000-8000-000000000001"
SECOND = "0190a6f0-0000-7000-8000-000000000002"


def channel(
    allowed: bool = True, reachable: bool = True, sent: int = 0, followed: int = 0
) -> dict[str, object]:
    return {"allowed": allowed, "reachable": reachable, "sent": sent, "followedByPayment": followed}


def inputs(**overrides: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        # 07:30 in India: the next 10:00 is the same day.
        "asOf": "2026-10-28T02:00:00Z",
        "bill": {
            "daysOverdue": 30,
            "shareUnpaid": 1.0,
            "paymentsOnThisBill": 0,
            "remindersSentThisBill": 0,
        },
        "history": {
            "pastBills": 4,
            "pastBillsPaidLate": 2,
            "averageDaysLate": 12,
            "pastBillsPaidInParts": 0,
        },
        "usualPaymentHour": None,
        "guardians": [
            {
                "userId": GUARDIAN,
                "push": channel(),
                "whatsapp": channel(allowed=False),
                "sms": channel(allowed=False),
            }
        ],
    }
    body.update(overrides)
    return body


def request(body: dict[str, Any] | None = None, **overrides: Any) -> ProposalRequest:
    values: dict[str, Any] = {
        "tenant_id": uuid.UUID(int=1),
        "kind": Kind.NUDGE,
        "entity_type": "invoice",
        "entity_id": uuid.UUID(int=7),
        "inputs": inputs() if body is None else body,
    }
    values.update(overrides)
    return ProposalRequest.model_validate(values)


# ------------------------------------------------------------------ features


def by_alias(model: type[BaseModel]) -> tuple[str | None, ...]:
    return tuple(f.alias for f in model.model_fields.values())


def test_the_feature_list_is_exactly_this() -> None:
    assert BILL_FEATURES == (
        "daysOverdue",
        "shareUnpaid",
        "paymentsOnThisBill",
        "remindersSentThisBill",
    )
    assert HISTORY_FEATURES == (
        "pastBills",
        "pastBillsPaidLate",
        "averageDaysLate",
        "pastBillsPaidInParts",
    )
    assert CHANNEL_FACTS == ("allowed", "reachable", "sent", "followedByPayment")
    # The models read what the lists say, and nothing more.
    assert by_alias(Bill) == BILL_FEATURES
    assert by_alias(History) == HISTORY_FEATURES
    assert by_alias(ChannelFacts) == CHANNEL_FACTS
    assert by_alias(FeeDefaultInputs) == (
        "asOf",
        "bill",
        "history",
        "usualPaymentHour",
        "guardians",
    )


def test_no_feature_is_a_protected_attribute() -> None:
    names = [*BILL_FEATURES, *HISTORY_FEATURES, *CHANNEL_FACTS, "usualPaymentHour", "asOf"]
    for name in names:
        for word in PROTECTED:
            assert word not in name.lower(), (name, word)
    for word in ("caste", "religion", "gender"):
        assert word in PROTECTED


@pytest.mark.parametrize(
    "extra",
    [
        {"caste": "x"},
        {"guardianGender": "f"},
        {"religion": "x"},
        {"concessionScheme": "rte"},
        {"amountPaise": 100},
    ],
)
async def test_a_protected_attribute_is_refused_at_any_depth(extra: dict[str, Any]) -> None:
    top = inputs(**extra)
    with pytest.raises(ModelInputError):
        await FeeDefaultBaseline().propose(request(top))
    nested = inputs()
    nested["history"] = {**nested["history"], **extra}
    with pytest.raises(ModelInputError):
        await FeeDefaultBaseline().propose(request(nested))


async def test_an_unknown_input_is_refused_not_ignored() -> None:
    with pytest.raises(ModelInputError, match="shoeSize"):
        await FeeDefaultBaseline().propose(request(inputs(shoeSize=9)))


async def test_only_nudges_about_invoices() -> None:
    with pytest.raises(ModelInputError):
        await FeeDefaultBaseline().propose(request(kind=Kind.RISK))
    with pytest.raises(ModelInputError):
        await FeeDefaultBaseline().propose(request(entity_type="student"))


# ------------------------------------------------------------------- scoring


async def test_every_point_is_explained() -> None:
    out = await FeeDefaultBaseline().propose(request())
    weights = sum(e.weight or 0 for e in out.evidence)
    assert round(weights) == out.payload["risk"]["score"]
    # 30/90*35 + 15 + 2/4*25 + 12/60*10 = 11.7 + 15 + 12.5 + 2 = 41.2
    assert out.payload["risk"] == {"score": 41, "band": "medium"}
    assert out.model == "baseline/fee-default-1"
    assert out.confidence == 0.9


async def test_no_history_is_scored_on_the_bill_alone_and_says_so() -> None:
    body = inputs(
        history={
            "pastBills": 0,
            "pastBillsPaidLate": 0,
            "averageDaysLate": 0,
            "pastBillsPaidInParts": 0,
        }
    )
    out = await FeeDefaultBaseline().propose(request(body))
    signals = [e.signal for e in out.evidence]
    assert "no_history" in signals
    assert "past_bills_paid_late" not in signals
    assert out.confidence == 0.35
    # 11.7 + 15
    assert out.payload["risk"]["score"] == 27


async def test_part_payments_lower_the_score_and_are_never_a_penalty() -> None:
    whole = await FeeDefaultBaseline().propose(request())
    parts = inputs(
        bill={
            "daysOverdue": 30,
            "shareUnpaid": 0.4,
            "paymentsOnThisBill": 2,
            "remindersSentThisBill": 0,
        },
        history={
            "pastBills": 4,
            "pastBillsPaidLate": 2,
            "averageDaysLate": 12,
            "pastBillsPaidInParts": 4,
        },
    )
    out = await FeeDefaultBaseline().propose(request(parts))
    assert out.payload["risk"]["score"] < whole.payload["risk"]["score"]
    in_parts = next(e for e in out.evidence if e.signal == "past_bills_paid_in_parts")
    assert in_parts.weight == 0.0
    assert "not counted against" in in_parts.detail


async def test_unanswered_reminders_and_long_arrears_make_it_high() -> None:
    body = inputs(
        bill={
            "daysOverdue": 120,
            "shareUnpaid": 1.0,
            "paymentsOnThisBill": 0,
            "remindersSentThisBill": 5,
        }
    )
    out = await FeeDefaultBaseline().propose(request(body))
    assert out.payload["risk"]["band"] == "high"
    assert any(e.signal == "reminders_sent_this_bill" for e in out.evidence)


async def test_the_same_inputs_give_the_same_proposal() -> None:
    a = await FeeDefaultBaseline().propose(request())
    b = await FeeDefaultBaseline().propose(request())
    assert a == b


# ------------------------------------------------------------------- nudging


async def test_the_channel_that_worked_before_is_recommended() -> None:
    body = inputs(
        guardians=[
            {
                "userId": GUARDIAN,
                "push": channel(sent=6, followed=1),
                "whatsapp": channel(sent=4, followed=4),
                "sms": channel(sent=0),
            }
        ]
    )
    out = await FeeDefaultBaseline().propose(request(body))
    [recipient] = out.payload["nudge"]["recipients"]
    assert recipient["channel"] == "whatsapp"
    assert "4 of 4" in recipient["why"]


async def test_a_channel_the_guardian_turned_off_is_never_recommended() -> None:
    body = inputs(
        guardians=[
            {
                "userId": GUARDIAN,
                "push": channel(allowed=False, sent=9, followed=9),
                "whatsapp": channel(reachable=False),
                "sms": channel(),
            }
        ]
    )
    out = await FeeDefaultBaseline().propose(request(body))
    assert out.payload["nudge"]["recipients"][0]["channel"] == "sms"


async def test_a_guardian_who_opted_out_of_everything_gets_no_channel() -> None:
    body = inputs(
        guardians=[
            {
                "userId": GUARDIAN,
                "push": channel(allowed=False),
                "whatsapp": channel(allowed=False),
                "sms": channel(allowed=False),
            },
            {
                "userId": SECOND,
                "push": channel(),
                "whatsapp": channel(allowed=False),
                "sms": channel(allowed=False),
            },
        ]
    )
    out = await FeeDefaultBaseline().propose(request(body))
    first, second = out.payload["nudge"]["recipients"]
    assert first["channel"] is None
    assert "every channel" in first["why"]
    assert second["channel"] == "push"
    assert out.payload["nudge"]["reachable"] == 1


async def test_no_guardian_is_said_not_guessed() -> None:
    out = await FeeDefaultBaseline().propose(request(inputs(guardians=[])))
    assert out.payload["nudge"]["recipients"] == []
    assert any(e.signal == "no_guardian" for e in out.evidence)


async def test_timing_follows_the_usual_hour_inside_the_school_day() -> None:
    # 07:30 IST; the family usually pays at 18:00, so 18:00 IST today.
    out = await FeeDefaultBaseline().propose(request(inputs(usualPaymentHour=18)))
    assert out.payload["nudge"]["sendAfter"] == "2026-10-28T12:30:00Z"
    # 02:00 is not a time to remind anybody: the default, 10:00 IST.
    out = await FeeDefaultBaseline().propose(request(inputs(usualPaymentHour=2)))
    assert out.payload["nudge"]["sendAfter"] == "2026-10-28T04:30:00Z"
    # Past the hour already: tomorrow.
    late = inputs(asOf=datetime(2026, 10, 28, 6, 0, tzinfo=UTC).isoformat())
    out = await FeeDefaultBaseline().propose(request(late))
    assert out.payload["nudge"]["sendAfter"] == "2026-10-29T04:30:00Z"


# ---------------------------------------------------------------------- http


def test_a_nudge_over_http_is_filed_as_a_proposal_by_the_baseline() -> None:
    store = MemoryStore()
    app = create_app(make_settings(), store, provider_for("fake"))
    auth = {"authorization": "Bearer test-service-token-that-is-long-enough"}
    body = {
        "tenantId": str(uuid.uuid4()),
        "kind": "nudge",
        "entityType": "invoice",
        "entityId": str(uuid.uuid4()),
        "inputs": inputs(),
    }
    with TestClient(app) as c:
        ok = c.post("/v1/proposals", json=body, headers=auth)
        assert ok.status_code == 201, ok.text
        assert ok.json()["proposal"]["model"] == "baseline/fee-default-1"
        assert ok.json()["confirmRequired"] is True

        refused = c.post(
            "/v1/proposals",
            json={**body, "inputs": inputs(religion="x")},
            headers=auth,
        )
        assert refused.status_code == 422
        assert refused.json()["error"] == "invalid_inputs"
        # The message names the field, never the value.
        assert '"x"' not in refused.text
    assert len(store.rows) == 1
