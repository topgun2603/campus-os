"""The fee-default risk model and the nudge it recommends (S4-AI-06).

A transparent points baseline, not a learned model. Every point of the score is
one of the five rules below, and every rule that scored is an evidence item
naming what it read and how many points it gave - so a bursar can see why a
family is ranked where it is, and argue with it. A learned model can replace
this provider later; it would have to explain itself at least as well.

What it reads is the school's own payment history for one bill and the child
it is for, as facts the API computed from the ledger (fee-risk.features.ts):

  bill      how many days overdue, what share is still unpaid, how many part
            payments have already been made on it, how many reminders about
            it have already gone out
  history   the child's earlier bills: how many, how many were paid late, by
            how many days on average, how many were paid in parts
  timing    the hour of day the family usually pays
  guardians for each guardian: which channels they allow fee reminders on,
            which of those can reach them (a phone in the app, a number on
            file), and how often a reminder on each was followed by a payment

**What it never reads.** No name, gender, religion, caste or community, no
category or concession scheme (a concession can encode a reserved category),
no address, no class or section, and no amount in rupees (an amount is a proxy
for income). The input models forbid unknown fields, so a caller that adds one
is refused with 422, and tests/test_fee_default.py pins the list.

**Part payments are not held against a family.** Owner decision D32 lets a
parent pay any part of a bill. Paying in parts lowers the unpaid share, which
lowers the score; a history of paying in parts adds nothing.

**It proposes; it sends nothing.** The output is one `nudge` proposal about
one invoice: the score and band with reasons, and for each guardian a channel
and a time. A person with write on invoicing_payments confirms it, and the API
then queues the reminder through the ordinary notification outbox, which still
applies the guardian's choices and quiet hours. A guardian with no channel left
gets `channel: null`, and the proposal says so rather than inventing one.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Final, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel

from .contract import Evidence, Kind, ModelOutput, ProposalRequest

MODEL_NAME: Final = "baseline/fee-default-1"

#: Every feature the score may read, by its wire name. Pinned by a test, and
#: the API's feature builder sends exactly these.
BILL_FEATURES: Final = (
    "daysOverdue",
    "shareUnpaid",
    "paymentsOnThisBill",
    "remindersSentThisBill",
)
HISTORY_FEATURES: Final = (
    "pastBills",
    "pastBillsPaidLate",
    "averageDaysLate",
    "pastBillsPaidInParts",
)
CHANNEL_FACTS: Final = ("allowed", "reachable", "sent", "followedByPayment")

#: Never a feature, whatever a caller sends. A substring match on input keys,
#: so 'guardianGender' and 'casteCategory' are refused as surely as 'gender'.
PROTECTED: Final = (
    "caste",
    "religion",
    "gender",
    "sex",
    "community",
    "category",
    "concession",
    "disability",
    "ethnicity",
    "language",
    "name",
    "address",
    "pincode",
    "income",
    "amount",
    "paise",
)

Channel = Literal["push", "whatsapp", "sms"]
CHANNELS: Final[tuple[Channel, ...]] = ("push", "whatsapp", "sms")

#: The school day reminders are timed into, in India's time. Quiet hours in
#: the outbox still apply on top; this only chooses a sensible hour.
IST: Final = ZoneInfo("Asia/Kolkata")
FIRST_HOUR: Final = 9
LAST_HOUR: Final = 19
DEFAULT_HOUR: Final = 10

#: Points per rule. They sum to 100.
OVERDUE_POINTS: Final = 35
UNPAID_POINTS: Final = 15
LATE_HISTORY_POINTS: Final = 25
DAYS_LATE_POINTS: Final = 10
REMINDER_POINTS: Final = 15


class ModelInputError(Exception):
    """The inputs cannot be scored. The message says which, never what they held."""


class _In(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid", frozen=True
    )


class Bill(_In):
    days_overdue: int = Field(ge=1, le=3650)
    share_unpaid: float = Field(gt=0, le=1, allow_inf_nan=False)
    payments_on_this_bill: int = Field(ge=0, le=1000)
    reminders_sent_this_bill: int = Field(ge=0, le=1000)


class History(_In):
    past_bills: int = Field(ge=0, le=10000)
    past_bills_paid_late: int = Field(ge=0, le=10000)
    average_days_late: float = Field(ge=0, le=3650, allow_inf_nan=False)
    past_bills_paid_in_parts: int = Field(ge=0, le=10000)


class ChannelFacts(_In):
    allowed: bool
    reachable: bool
    sent: int = Field(ge=0, le=10000)
    followed_by_payment: int = Field(ge=0, le=10000)


class GuardianFacts(_In):
    user_id: UUID
    push: ChannelFacts
    whatsapp: ChannelFacts
    sms: ChannelFacts


class FeeDefaultInputs(_In):
    #: When the API asked: the score is a function of its inputs alone.
    as_of: datetime
    bill: Bill
    history: History
    usual_payment_hour: int | None = Field(default=None, ge=0, le=23)
    guardians: list[GuardianFacts] = Field(max_length=10)


def refuse_protected(inputs: object, path: str = "inputs") -> None:
    """Raises if any key, at any depth, names a protected attribute."""
    if isinstance(inputs, dict):
        for key, value in inputs.items():
            lowered = str(key).lower()
            for word in PROTECTED:
                if word in lowered:
                    raise ModelInputError(
                        f"{path}.{key} is not something the fee-default model may read."
                    )
            refuse_protected(value, f"{path}.{key}")
    elif isinstance(inputs, list):
        for item in inputs:
            refuse_protected(item, path)


def _points(value: float, cap: float, points: int) -> float:
    return round(min(value, cap) / cap * points, 1)


def score(inputs: FeeDefaultInputs) -> tuple[int, list[Evidence], float]:
    """The score out of 100, the reasons it is made of, and how sure it is."""
    bill, history = inputs.bill, inputs.history
    evidence: list[Evidence] = []

    overdue = _points(bill.days_overdue, 90, OVERDUE_POINTS)
    evidence.append(
        Evidence(
            signal="days_overdue",
            detail=f"This bill is {bill.days_overdue} day(s) past its due date.",
            weight=overdue,
        )
    )

    unpaid = round(bill.share_unpaid * UNPAID_POINTS, 1)
    if bill.payments_on_this_bill:
        detail = (
            f"{round(bill.share_unpaid * 100)}% of it is still unpaid after "
            f"{bill.payments_on_this_bill} part payment(s); paying in parts is allowed "
            "and lowers this."
        )
    else:
        detail = "Nothing has been paid on it yet."
    evidence.append(Evidence(signal="share_unpaid", detail=detail, weight=unpaid))

    late = days_late = 0.0
    if history.past_bills:
        paid_late = min(history.past_bills_paid_late, history.past_bills)
        late = round(paid_late / history.past_bills * LATE_HISTORY_POINTS, 1)
        evidence.append(
            Evidence(
                signal="past_bills_paid_late",
                detail=f"{paid_late} of {history.past_bills} earlier bill(s) were paid late.",
                weight=late,
            )
        )
        days_late = _points(history.average_days_late, 60, DAYS_LATE_POINTS)
        evidence.append(
            Evidence(
                signal="average_days_late",
                detail=(
                    f"Earlier bills were settled {round(history.average_days_late)} day(s) "
                    "after their due date on average."
                ),
                weight=days_late,
            )
        )
        if history.past_bills_paid_in_parts:
            evidence.append(
                Evidence(
                    signal="past_bills_paid_in_parts",
                    detail=(
                        f"{history.past_bills_paid_in_parts} earlier bill(s) were paid in parts. "
                        "That is allowed and is not counted against the family."
                    ),
                    weight=0.0,
                )
            )
    else:
        evidence.append(
            Evidence(
                signal="no_history",
                detail=(
                    "No earlier bills at this school to learn from; the score rests on this "
                    "bill alone and is less certain."
                ),
                weight=0.0,
            )
        )

    reminders = _points(bill.reminders_sent_this_bill, 3, REMINDER_POINTS)
    if bill.reminders_sent_this_bill:
        evidence.append(
            Evidence(
                signal="reminders_sent_this_bill",
                detail=(
                    f"{bill.reminders_sent_this_bill} reminder(s) about this bill have already "
                    "gone out without it being settled."
                ),
                weight=reminders,
            )
        )

    total = round(overdue + unpaid + late + days_late + reminders)
    confidence = 0.35 if not history.past_bills else min(0.9, 0.5 + 0.1 * history.past_bills)
    return max(0, min(100, total)), evidence, round(confidence, 4)


def band(points: int) -> str:
    if points >= 65:
        return "high"
    if points >= 35:
        return "medium"
    return "low"


def recommend_channel(guardian: GuardianFacts) -> tuple[Channel | None, str]:
    """The channel most often followed by a payment, among those allowed and reachable.

    Laplace-smoothed, so one lucky SMS does not outrank a push that has worked
    nine times in ten. Ties go to the cheapest: push, then WhatsApp, then SMS.
    """
    facts: dict[Channel, ChannelFacts] = {
        "push": guardian.push,
        "whatsapp": guardian.whatsapp,
        "sms": guardian.sms,
    }
    usable = [c for c in CHANNELS if facts[c].allowed and facts[c].reachable]
    if not usable:
        if not any(f.allowed for f in facts.values()):
            return None, "This guardian has turned off fee reminders on every channel."
        return None, "No channel this guardian allows can reach them (no app, no number)."

    def rate(channel: Channel) -> float:
        f = facts[channel]
        return (min(f.followed_by_payment, f.sent) + 1) / (f.sent + 2)

    best = max(usable, key=lambda c: (rate(c), -CHANNELS.index(c)))
    f = facts[best]
    if f.sent:
        why = (
            f"{min(f.followed_by_payment, f.sent)} of {f.sent} earlier {best} reminder(s) "
            "were followed by a payment."
        )
    else:
        why = f"{best} is the first channel this guardian allows; no earlier reminders to compare."
    return best, why


def send_after(inputs: FeeDefaultInputs) -> datetime:
    """The next school-day hour the family usually pays at, or 10:00, in India's time."""
    hour = inputs.usual_payment_hour
    if hour is None or not FIRST_HOUR <= hour <= LAST_HOUR:
        hour = DEFAULT_HOUR
    now = inputs.as_of.astimezone(IST)
    at = now.replace(hour=hour, minute=0, second=0, microsecond=0)
    if at <= now:
        at += timedelta(days=1)
    return at.astimezone(UTC)


class FeeDefaultBaseline:
    """The provider for `nudge` proposals about an invoice."""

    name: Final = MODEL_NAME

    async def propose(self, request: ProposalRequest) -> ModelOutput:
        if request.kind is not Kind.NUDGE or request.entity_type != "invoice":
            raise ModelInputError("The fee-default model proposes nudges about invoices only.")
        refuse_protected(request.inputs)
        try:
            inputs = FeeDefaultInputs.model_validate(request.inputs)
        except ValidationError as e:
            fields = sorted({".".join(str(p) for p in err["loc"]) for err in e.errors()})
            raise ModelInputError(f"Invalid fee-default inputs: {', '.join(fields)}.") from e

        points, evidence, confidence = score(inputs)
        when = send_after(inputs)
        recipients: list[dict[str, str | None]] = []
        for guardian in inputs.guardians:
            channel, why = recommend_channel(guardian)
            recipients.append({"userId": str(guardian.user_id), "channel": channel, "why": why})
            evidence.append(
                Evidence(
                    signal="channel_choice",
                    detail=why,
                    entity_type="app_user",
                    entity_id=guardian.user_id,
                )
            )
        if not recipients:
            evidence.append(
                Evidence(
                    signal="no_guardian",
                    detail="No guardian is linked to this child; nobody can be reminded.",
                )
            )

        reachable = [r for r in recipients if r["channel"] is not None]
        return ModelOutput(
            payload={
                "invoiceId": str(request.entity_id),
                "risk": {"score": points, "band": band(points)},
                "nudge": {
                    "sendAfter": when.isoformat().replace("+00:00", "Z"),
                    "recipients": recipients,
                    "reachable": len(reachable),
                },
                # What the score was computed against, so the API can tell
                # when the bill has moved since.
                "asOf": inputs.as_of.astimezone(UTC).isoformat().replace("+00:00", "Z"),
                "features": {
                    "bill": inputs.bill.model_dump(by_alias=True),
                    "history": inputs.history.model_dump(by_alias=True),
                    "usualPaymentHour": inputs.usual_payment_hour,
                },
            },
            evidence=evidence,
            confidence=confidence,
            model=self.name,
        )
