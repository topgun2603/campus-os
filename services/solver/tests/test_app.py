"""The HTTP surface: what the API sends, what it gets back, what is refused."""

from __future__ import annotations

from fastapi.testclient import TestClient

from solver.app import app

client = TestClient(app)


def test_health_answers():
    assert client.get("/health").json() == {"status": "ok"}


def test_a_solve_round_trips_the_wire_shape():
    response = client.post(
        "/solve",
        json={
            "days": [1, 2],
            "periodIds": ["p1", "p2", "p3"],
            "lessons": [
                {"id": "a", "sectionId": "8A", "subjectId": "math", "teacherId": "t1", "periodsPerWeek": 2},
                {"id": "b", "sectionId": "8B", "subjectId": "math", "teacherId": "t1", "periodsPerWeek": 2},
            ],
            "teacherBlocks": [{"teacherId": "t1", "day": 2, "periodId": "p2"}],
            "timeLimitSeconds": 2,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] in ("optimal", "feasible")
    assert len(body["assignments"]) == 4
    assert {"day": 2, "periodId": "p2"} not in [
        {"day": a["day"], "periodId": a["periodId"]} for a in body["assignments"]
    ]
    assert "conflicts" not in body


def test_infeasible_is_an_answer_not_an_error():
    response = client.post(
        "/solve",
        json={
            "days": [1],
            "periodIds": ["p1"],
            "lessons": [{"id": "a", "sectionId": "8A", "teacherId": "t1", "periodsPerWeek": 3}],
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "infeasible"
    kinds = {c["kind"] for c in body["conflicts"]}
    assert {"section_overloaded", "teacher_overloaded"} <= kinds


def test_a_time_limit_past_the_ceiling_is_refused():
    response = client.post(
        "/solve",
        json={"days": [1], "periodIds": ["p1"], "lessons": [], "timeLimitSeconds": 600},
    )
    assert response.status_code == 422
