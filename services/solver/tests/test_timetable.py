"""
The solver, without HTTP.

What matters is what a school would notice: a proposed week with a teacher in
two rooms, a lesson short of its periods, a refusal that does not say why, or
a button that spins for a minute. One test per way of getting that wrong.
"""

from __future__ import annotations

import time
from collections import Counter

from solver.timetable import Block, Lesson, Problem, solve

DAYS = [1, 2, 3, 4, 5]
PERIODS = ["p1", "p2", "p3", "p4", "p5", "p6"]


def school() -> Problem:
    """Two sections of Grade 8 sharing four teachers and one lab."""
    lessons = []
    for section in ("8A", "8B"):
        lessons += [
            Lesson(f"{section}-math", section, "math", "bhatia", None, 6),
            Lesson(f"{section}-sci", section, "sci", "iyer", None, 5),
            Lesson(f"{section}-lab", section, "lab", "iyer", "Lab 2", 2),
            Lesson(f"{section}-eng", section, "eng", "kapoor", None, 6),
            Lesson(f"{section}-hin", section, "hin", "verma", None, 5),
        ]
    return Problem(
        days=DAYS,
        period_ids=PERIODS,
        lessons=lessons,
        teacher_blocks=[Block("bhatia", 3, None), Block("kapoor", 1, "p1")],
        room_blocks=[Block("lab 2", 2, None)],
        max_per_day=2,
        time_limit_seconds=10,
    )


def test_a_small_week_solves_with_no_clashes():
    problem = school()
    result = solve(problem)

    assert result["status"] in ("optimal", "feasible"), result
    placed = result["assignments"]
    lessons = {lesson.id: lesson for lesson in problem.lessons}

    # Every lesson exactly as often as planned.
    counts = Counter(a["lessonId"] for a in placed)
    assert counts == {lesson.id: lesson.periods_per_week for lesson in problem.lessons}

    # The three clashes the schema refuses, refused here first.
    def clashes(key):
        seen = Counter(
            (key(lessons[a["lessonId"]]), a["day"], a["periodId"])
            for a in placed
            if key(lessons[a["lessonId"]]) is not None
        )
        return [k for k, n in seen.items() if n > 1]

    assert clashes(lambda l: l.section_id) == []
    assert clashes(lambda l: l.teacher_id) == []
    assert clashes(lambda l: l.room.strip().lower() if l.room else None) == []

    # Ms. Bhatia is away on Wednesday; Ms. Kapoor misses first period Monday.
    for a in placed:
        lesson = lessons[a["lessonId"]]
        assert not (lesson.teacher_id == "bhatia" and a["day"] == 3)
        assert not (lesson.teacher_id == "kapoor" and a["day"] == 1 and a["periodId"] == "p1")
        assert not (lesson.room == "Lab 2" and a["day"] == 2), "the lab is taken on Tuesday"

    # Subject spacing: no section takes one subject more than twice a day.
    per_day = Counter(
        (lessons[a["lessonId"]].section_id, lessons[a["lessonId"]].subject_id, a["day"])
        for a in placed
    )
    assert max(per_day.values()) <= 2


def test_a_week_every_section_fills_is_found_quickly_with_a_lesson_in_every_slot():
    """
    Every period of every section taken, teachers shared across sections: the
    shape of a real school's week (owner, 2026-11-16) that ran out of time
    while every rule sat behind an assumption literal.
    """
    sections = [f"S{i}" for i in range(1, 7)]
    subjects = ["a", "b", "c", "d", "e"]
    lessons = [
        # Each subject has two teachers, each taking three sections: 18 periods.
        Lesson(f"{s}-{k}", s, k, f"{k}-{'x' if i < 3 else 'y'}", None, 6)
        for i, s in enumerate(sections)
        for k in subjects
    ]
    problem = Problem(days=DAYS, period_ids=PERIODS, lessons=lessons, max_per_day=2, time_limit_seconds=20)
    started = time.monotonic()
    result = solve(problem)
    assert result["status"] in ("optimal", "feasible"), result
    assert time.monotonic() - started < 15, "a full week is not a minute's spinner"

    placed = result["assignments"]
    by_id = {lesson.id: lesson for lesson in lessons}
    filled = Counter((by_id[a["lessonId"]].section_id, a["day"], a["periodId"]) for a in placed)
    assert len(filled) == len(sections) * len(DAYS) * len(PERIODS), "every slot of every section holds a lesson"
    assert max(filled.values()) == 1
    teachers = Counter((by_id[a["lessonId"]].teacher_id, a["day"], a["periodId"]) for a in placed)
    assert max(teachers.values()) == 1, "no teacher in two places"


def test_a_real_schools_full_week_is_found_within_the_creators_time():
    """
    52 sections, every one of 42 periods taken, 374 section-subject pairs
    (2,184 periods), 100 teachers - a
    real school's week (owner, 2026-11-16), ids made anonymous. With every rule
    behind an assumption literal no week was found in 30 seconds; plain, a
    week comes in about five.
    """
    from pathlib import Path
    import json

    from solver.timetable import parse

    payload = json.loads((Path(__file__).parent / "fixtures" / "full_week.json").read_text())
    payload["timeLimitSeconds"] = 15
    problem = parse(payload)
    result = solve(problem)
    assert result["status"] in ("optimal", "feasible"), result.get("message", result["status"])

    placed = result["assignments"]
    assert len(placed) == sum(lesson.periods_per_week for lesson in problem.lessons)
    by_id = {lesson.id: lesson for lesson in problem.lessons}
    for key in (lambda l: l.section_id, lambda l: l.teacher_id):
        seen = Counter((key(by_id[a["lessonId"]]), a["day"], a["periodId"]) for a in placed if key(by_id[a["lessonId"]]))
        assert max(seen.values()) == 1, "nobody in two places"


def test_the_same_input_proposes_the_same_week():
    first = solve(school())
    second = solve(school())
    assert first["assignments"] == second["assignments"]


def test_an_overloaded_teacher_is_named_with_the_numbers():
    problem = school()
    # Mr. Iyer teaches science and lab to two sections: 14 periods. Away four
    # days of five, he has six.
    problem.teacher_blocks += [Block("iyer", d, None) for d in (1, 2, 3, 4)]
    result = solve(problem)

    assert result["status"] == "infeasible"
    iyer = [c for c in result["conflicts"] if c["kind"] == "teacher_overloaded"]
    assert iyer == [
        {
            "kind": "teacher_overloaded",
            "teacherId": "iyer",
            "needed": 14,
            "available": 6,
            "lessonIds": ["8A-sci", "8A-lab", "8B-sci", "8B-lab"],
        }
    ]


def test_a_subject_needing_more_days_than_the_week_has_is_spacing():
    problem = Problem(
        days=[1, 2],
        period_ids=PERIODS,
        lessons=[Lesson("8A-math", "8A", "math", "bhatia", None, 5)],
        max_per_day=2,
    )
    result = solve(problem)
    assert result["status"] == "infeasible"
    assert result["conflicts"][0]["kind"] == "spacing"
    assert result["conflicts"][0]["needed"] == 5
    assert result["conflicts"][0]["available"] == 4


def test_a_combination_no_count_catches_is_explained_by_its_rules():
    """
    Every count passes and the week still cannot be built.

    One section, one day, two periods. Ms. Bhatia and Mr. Iyer each teach it
    once, and each is away for the first period - so both need the second,
    and a section is in one lesson at a time. No single number is wrong; the
    three rules together are, and the explanation has to name all three.
    """
    problem = Problem(
        days=[1],
        period_ids=["p1", "p2"],
        lessons=[
            Lesson("a", "8A", "math", "bhatia", None, 1),
            Lesson("b", "8A", "sci", "iyer", None, 1),
        ],
        teacher_blocks=[Block("bhatia", 1, "p1"), Block("iyer", 1, "p1")],
        workers=1,
    )
    result = solve(problem)

    assert result["status"] == "infeasible", result
    [conflict] = result["conflicts"]
    assert conflict["kind"] == "combination"
    rules = {(r["kind"], r.get("teacherId") or r.get("sectionId")) for r in conflict["rules"]}
    assert ("section", "8A") in rules
    assert ("unavailable", "bhatia") in rules
    assert ("unavailable", "iyer") in rules
    assert conflict["lessonIds"] == ["a", "b"]


def test_the_time_limit_is_honoured():
    """
    A school-sized week under a one-second limit comes back in about a second.

    Thirty sections, forty teachers, six days of eight periods. Whatever the
    answer - optimal, merely feasible, or "none found in time" - it arrives
    inside the bound, because a solve that outlives the request is work
    nobody receives.
    """
    lessons = []
    subjects = ["math", "sci", "eng", "hin", "ss", "cs", "art", "pe"]
    weekly = [7, 6, 6, 6, 5, 4, 2, 3]
    for s in range(30):
        for j, (subject, n) in enumerate(zip(subjects, weekly)):
            teacher = f"t{(s * 3 + j * 7) % 40}"
            lessons.append(Lesson(f"s{s}-{subject}", f"s{s}", subject, teacher, None, n))
    problem = Problem(
        days=[1, 2, 3, 4, 5, 6],
        period_ids=[f"p{i}" for i in range(1, 9)],
        lessons=lessons,
        max_per_day=2,
        time_limit_seconds=1.0,
    )

    started = time.monotonic()
    result = solve(problem)
    elapsed = time.monotonic() - started

    assert result["status"] in ("optimal", "feasible", "timeout", "infeasible")
    # Building the model is counted too; a generous margin for a slow runner,
    # and still nowhere near what an unbounded solve would take.
    assert elapsed < 4.0, f"took {elapsed:.2f}s against a 1s limit"


def test_nothing_to_place_is_an_empty_week_not_an_error():
    result = solve(Problem(days=DAYS, period_ids=PERIODS, lessons=[]))
    assert result["status"] == "optimal"
    assert result["assignments"] == []
