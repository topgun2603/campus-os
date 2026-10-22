"""Model providers. There is one, and it is fake on purpose.

S4-AI-01 is the gateway and the contract, not a model. The real ones are their
own items - risk (S4-AI-03, XGBoost + SHAP), papers (S4-AI-04, Claude with
retrieval), OCR (S4-AI-05, vendor open in DEC-05) - and each arrives as a
provider here. Until then the fake exercises the whole path end to end, from
request to row to audit event, without a key, a network call or a number
somebody invented and passed off as a model's.

It is honest about itself: its model name, stored on every row it produces,
is 'fake/deterministic-1', and production refuses to start with it.
"""

from __future__ import annotations

import hashlib
import json
from typing import Final, Protocol

from .config import FAKE_PROVIDER, ConfigError
from .contract import Evidence, ModelOutput, ProposalRequest


class ModelProvider(Protocol):
    """Turns a request into a proposal's content. Writes nothing anywhere."""

    @property
    def name(self) -> str: ...

    async def propose(self, request: ProposalRequest) -> ModelOutput: ...


class FakeModel:
    """Deterministic: the same request always yields the same proposal.

    Determinism is the property a test needs and the property that makes an
    idempotent retry indistinguishable from the first attempt. The output is a
    digest of the request, labelled as such - it does not pretend to be a risk
    score or a paper.
    """

    name: Final = "fake/deterministic-1"
    #: Evidence items beyond this are summarised, so a large input cannot make
    #: an unbounded row.
    MAX_EVIDENCE: Final = 20

    async def propose(self, request: ProposalRequest) -> ModelOutput:
        canonical = json.dumps(
            {
                "kind": request.kind.value,
                "entityType": request.entity_type,
                "entityId": str(request.entity_id),
                "inputs": request.inputs,
            },
            sort_keys=True,
            separators=(",", ":"),
            default=str,
        )
        digest = hashlib.sha256(canonical.encode()).hexdigest()

        keys = sorted(request.inputs)
        evidence = [
            Evidence(signal="input", detail=f"Read the input named {key!r}.")
            for key in keys[: self.MAX_EVIDENCE]
        ]
        if len(keys) > self.MAX_EVIDENCE:
            evidence.append(
                Evidence(
                    signal="input",
                    detail=f"And {len(keys) - self.MAX_EVIDENCE} more inputs.",
                )
            )
        if not evidence:
            evidence = [
                Evidence(
                    signal="request",
                    detail="No inputs were supplied; the fake model read only the request.",
                    entity_type=request.entity_type,
                    entity_id=request.entity_id,
                )
            ]

        return ModelOutput(
            payload={
                "fake": True,
                "summary": f"A deterministic stand-in for a {request.kind.value} model.",
                "digest": digest[:16],
                "inputsRead": len(keys),
            },
            evidence=evidence,
            # Four places, because that is what numeric(5,4) keeps - so what
            # this returns is what the row holds.
            confidence=round(int(digest[:8], 16) / 0xFFFFFFFF, 4),
            model=self.name,
        )


def provider_for(name: str) -> ModelProvider:
    if name == FAKE_PROVIDER:
        return FakeModel()
    raise ConfigError(f"No model provider named {name!r}.")
