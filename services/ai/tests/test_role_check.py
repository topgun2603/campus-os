"""The service refuses to run as anything that can do more than propose.

Unit tests of the decision. test_postgres.py runs the same check against the
real role, and against the API's role, which it must refuse.
"""

from __future__ import annotations

import pytest

from ai_gateway.store import UnsafeRole, check_role


def row(**overrides: object) -> dict[str, object]:
    values: dict[str, object] = {
        "rolname": "ai_school_ai",
        "rolsuper": False,
        "rolbypassrls": False,
        "writable": ["ai_proposal"],
    }
    values.update(overrides)
    return values


def test_the_intended_role_passes() -> None:
    check_role(row())


def test_a_superuser_is_refused() -> None:
    with pytest.raises(UnsafeRole, match="bypasses row level security"):
        check_role(row(rolname="postgres", rolsuper=True))


def test_a_role_that_bypasses_rls_is_refused() -> None:
    with pytest.raises(UnsafeRole, match="bypasses row level security"):
        check_role(row(rolbypassrls=True))


def test_a_role_that_can_write_anything_else_is_refused_and_named() -> None:
    with pytest.raises(UnsafeRole, match="can also write exam_mark, student"):
        check_role(row(rolname="ai_school_app", writable=["ai_proposal", "exam_mark", "student"]))


def test_a_role_that_cannot_write_proposals_is_refused() -> None:
    with pytest.raises(UnsafeRole, match="cannot write ai_proposal"):
        check_role(row(writable=[]))


def test_a_long_list_of_extra_tables_is_summarised() -> None:
    tables = ["ai_proposal", *(f"t{i:02d}" for i in range(20))]
    with pytest.raises(UnsafeRole, match=r"t07 and 12 more"):
        check_role(row(writable=tables))
