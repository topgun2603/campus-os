"""The fake model, and the shape every model's output must have."""

from __future__ import annotations

import uuid

import pytest
from pydantic import ValidationError

from ai_gateway.config import ConfigError
from ai_gateway.contract import Evidence, Kind, ModelOutput, ProposalRequest
from ai_gateway.fee_default import FeeDefaultBaseline
from ai_gateway.models import ByKind, FakeModel, provider_for

pytestmark = pytest.mark.anyio


def request(**overrides: object) -> ProposalRequest:
    values: dict[str, object] = {
        "tenant_id": uuid.UUID(int=1),
        "kind": Kind.RISK,
        "entity_type": "student",
        "entity_id": uuid.UUID(int=2),
        "inputs": {"attendance_rate": 0.61, "average": 48},
    }
    values.update(overrides)
    return ProposalRequest.model_validate(values)


async def test_the_same_request_yields_the_same_proposal() -> None:
    a = await FakeModel().propose(request())
    b = await FakeModel().propose(request())
    assert a == b


async def test_a_different_request_yields_a_different_proposal() -> None:
    a = await FakeModel().propose(request())
    b = await FakeModel().propose(request(entity_id=uuid.UUID(int=3)))
    assert a.payload["digest"] != b.payload["digest"]


async def test_it_says_it_is_fake_on_every_output() -> None:
    out = await FakeModel().propose(request())
    assert out.model == "fake/deterministic-1"
    assert out.payload["fake"] is True


async def test_every_input_it_read_is_evidence() -> None:
    out = await FakeModel().propose(request())
    assert [e.detail for e in out.evidence] == [
        "Read the input named 'attendance_rate'.",
        "Read the input named 'average'.",
    ]


async def test_no_inputs_still_yields_evidence() -> None:
    out = await FakeModel().propose(request(inputs={}))
    assert len(out.evidence) == 1
    assert out.evidence[0].entity_id == uuid.UUID(int=2)


async def test_evidence_is_bounded_however_large_the_input() -> None:
    out = await FakeModel().propose(request(inputs={f"k{i}": i for i in range(500)}))
    assert len(out.evidence) == FakeModel.MAX_EVIDENCE + 1
    assert out.evidence[-1].detail == "And 480 more inputs."


async def test_confidence_is_a_probability_to_four_places() -> None:
    for i in range(50):
        out = await FakeModel().propose(request(entity_id=uuid.UUID(int=i)))
        assert out.confidence is not None
        assert 0 <= out.confidence <= 1
        assert round(out.confidence, 4) == out.confidence


def test_a_model_output_without_evidence_is_not_an_output() -> None:
    # The same rule as 0055's ai_proposal_has_evidence, one layer earlier.
    with pytest.raises(ValidationError):
        ModelOutput(payload={}, evidence=[], model="m")


@pytest.mark.parametrize("confidence", [-0.1, 1.5, float("nan"), float("inf")])
def test_a_confidence_outside_zero_to_one_is_refused(confidence: float) -> None:
    with pytest.raises(ValidationError):
        ModelOutput(
            payload={},
            evidence=[Evidence(signal="x", detail="y")],
            confidence=confidence,
            model="m",
        )


def test_only_the_fake_provider_exists() -> None:
    provider = provider_for("fake")
    assert isinstance(provider, ByKind)
    assert isinstance(provider.default, FakeModel)
    # A nudge is the fee-default baseline whichever provider is configured.
    assert isinstance(provider.kinds[Kind.NUDGE], FeeDefaultBaseline)
    assert set(provider.kinds) == {Kind.NUDGE}
    with pytest.raises(ConfigError):
        provider_for("claude")
