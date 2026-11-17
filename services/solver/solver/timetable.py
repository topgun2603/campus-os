"""
A week of lessons, placed by CP-SAT.

This module is a pure function from a problem to an answer. It holds no
credentials, opens no database and knows no names - only ids - so the most a
bug here can do is propose a bad grid, which the API then refuses to commit
because the schema's unique keys are the real floor. "The clashes are the
schema's job" (0032_timetable.sql); the solver's job is to not propose one.

The model
---------

A *slot* is a weekday and a teaching period. A *lesson* is one section taking
one subject from one teacher, `periods_per_week` times, optionally in a fixed
room (a lab) and otherwise in the section's own room.

    x[lesson, slot]  is 1 when that lesson is taught in that slot

Hard constraints, each a group that can be named when the week cannot be built:

    demand       a lesson is taught exactly periods_per_week times
    section      a section is in at most one lesson per slot
    teacher      a teacher is in at most one lesson per slot
    room         a room holds at most one lesson per slot
    unavailable  a teacher is not given a slot they are away for
    spacing      a section takes one subject at most max_per_day times a day

The objective is the "Teacher load balanced" check on the screen: the sum,
over teachers, of their busiest day. It is a preference, not a rule, and it is
what the time limit cuts short - a grid that satisfies every rule but is not
proven the most even is still returned, marked `feasible` instead of `optimal`.

When there is no week
---------------------

Two passes, so that the common case reads as a sentence. First arithmetic:
a teacher with 34 periods and 30 slots, a section with more lessons than the
week has periods, a subject needed six times in a five-day week at one a day.
Those are found without a solver and say exactly what to change.

Only if the arithmetic passes does CP-SAT run - first with every rule plain,
which is the search. If that proves infeasibility, a second model puts every
constraint group behind an assumption literal, and the assumptions it needs
are the conflicting groups - an explanation of which rules cannot all hold at
once, rather than a status code. The literals are not in the first model
because they stop presolve simplifying what they guard: a full week that
solves in seconds plain did not solve in 30 seconds with them.
"""

from __future__ import annotations

import time
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from ortools.sat.python import cp_model

# A hard ceiling regardless of what a caller asks for. The API runs this inside
# a request, and a solve that outlives the request is work nobody receives.
MAX_TIME_LIMIT_SECONDS = 60.0


@dataclass(frozen=True)
class Lesson:
    id: str
    section_id: str
    subject_id: str | None
    teacher_id: str | None
    room: str | None
    periods_per_week: int


@dataclass(frozen=True)
class Block:
    """A teacher away, or a room taken, for a day or for one period of it."""

    key: str
    day: int
    period_id: str | None


@dataclass
class Problem:
    days: list[int]
    period_ids: list[str]
    lessons: list[Lesson]
    teacher_blocks: list[Block] = field(default_factory=list)
    room_blocks: list[Block] = field(default_factory=list)
    max_per_day: int = 2
    time_limit_seconds: float = 10.0
    workers: int = 8


def room_key(room: str | None) -> str | None:
    """The index's own idea of a room: 'Lab 2' and ' lab 2' are one room."""
    if room is None:
        return None
    key = room.strip().lower()
    return key or None


def parse(payload: dict[str, Any]) -> Problem:
    """The wire shape (camelCase, as the API sends it) to a Problem."""

    def block(item: dict[str, Any], key_name: str) -> Block:
        key = item[key_name]
        if key_name == "room":
            key = room_key(key) or ""
        return Block(key=key, day=int(item["day"]), period_id=item.get("periodId"))

    return Problem(
        days=[int(d) for d in payload["days"]],
        period_ids=list(payload["periodIds"]),
        lessons=[
            Lesson(
                id=item["id"],
                section_id=item["sectionId"],
                subject_id=item.get("subjectId"),
                teacher_id=item.get("teacherId"),
                room=item.get("room"),
                periods_per_week=int(item["periodsPerWeek"]),
            )
            for item in payload["lessons"]
        ],
        teacher_blocks=[block(b, "teacherId") for b in payload.get("teacherBlocks", [])],
        room_blocks=[block(b, "room") for b in payload.get("roomBlocks", [])],
        max_per_day=int(payload.get("maxPerDay", 2)),
        time_limit_seconds=float(payload.get("timeLimitSeconds", 10.0)),
        workers=int(payload.get("workers", 8)),
    )


def solve(problem: Problem) -> dict[str, Any]:
    """Place every lesson, or say why the week cannot hold them."""
    started = time.monotonic()
    slots = [(d, p) for d in problem.days for p in problem.period_ids]

    def answer(result: dict[str, Any]) -> dict[str, Any]:
        result["wallSeconds"] = round(time.monotonic() - started, 3)
        return result

    if not problem.lessons:
        return answer({"status": "optimal", "assignments": [], "objective": 0})

    conflicts = arithmetic_conflicts(problem, slots)
    if conflicts:
        return answer({"status": "infeasible", "conflicts": conflicts})

    limit = min(max(problem.time_limit_seconds, 0.1), MAX_TIME_LIMIT_SECONDS)

    # The search itself, with every rule plain. Assumption literals on every
    # group - which is what lets an impossible week be explained - also stop
    # presolve from simplifying the rules they guard. On a full week (52
    # sections, every period taken, owner 2026-11-16) that model found no grid
    # in 30 seconds; this one finds one in about 5 and proves the most even in
    # under 20. The explaining model is built only once a week is proven
    # impossible, which is the one time its answer is needed.
    built = build(problem, slots, explain=False)
    solver = configured(problem, limit)
    status = solver.Solve(built.model)

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        x = built.x
        assignments = [
            {"lessonId": lesson.id, "day": slots[si][0], "periodId": slots[si][1]}
            for li, lesson in enumerate(problem.lessons)
            for si in range(len(slots))
            if solver.Value(x[li, si])
        ]
        return answer(
            {
                "status": "optimal" if status == cp_model.OPTIMAL else "feasible",
                "assignments": assignments,
                "objective": int(solver.ObjectiveValue()) if built.has_objective else 0,
            }
        )

    if status == cp_model.INFEASIBLE:
        # Proven impossible: now ask which rules collide, on the time left.
        left = max(limit - (time.monotonic() - started), 1.0)
        explaining = build(problem, slots, explain=True)
        again = configured(problem, left)
        if again.Solve(explaining.model) == cp_model.INFEASIBLE:
            core = again.SufficientAssumptionsForInfeasibility()
            index = {literal.Index(): i for i, literal in enumerate(explaining.literals)}
            involved = [explaining.groups[index[c]] for c in core if c in index]
            return answer({"status": "infeasible", "conflicts": explain_core(involved)})
        # Impossible, but the reason did not come in time.
        return answer({"status": "infeasible", "conflicts": []})

    # UNKNOWN: the clock ran out before any week was found, which is not the
    # same as there being none.
    return answer(
        {
            "status": "timeout",
            "message": (
                f"No timetable was found within {limit:g} seconds. "
                "That is not proof there is none - allow longer, or loosen a constraint."
            ),
        }
    )


@dataclass
class Built:
    model: cp_model.CpModel
    x: dict[tuple[int, int], cp_model.IntVar]
    groups: list[dict[str, Any]]
    literals: list[cp_model.IntVar]
    has_objective: bool


def configured(problem: Problem, seconds: float) -> cp_model.CpSolver:
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = min(max(seconds, 0.1), MAX_TIME_LIMIT_SECONDS)
    solver.parameters.num_workers = max(1, problem.workers)
    # Same input, same grid. A school pressing "re-solve" twice and getting two
    # different timetables would reasonably stop trusting the button.
    solver.parameters.random_seed = 7
    return solver


def build(problem: Problem, slots: list[tuple[int, str]], explain: bool) -> Built:
    """
    The model, plain for searching or with every group behind an assumption
    literal for explaining.

    Searching uses CP-SAT's own at-most-one and exactly-one (a section whose
    lessons fill the week takes exactly one lesson in every slot), which
    propagate harder than the same rule written as a sum, and carries the
    objective. Explaining keeps each group a sum it can switch off and has no
    objective: it only has to prove which groups cannot all hold.
    """
    model = cp_model.CpModel()

    blocked_teacher = blocked_slots(problem.teacher_blocks, problem.period_ids)
    blocked_room = blocked_slots(problem.room_blocks, problem.period_ids)

    x: dict[tuple[int, int], cp_model.IntVar] = {}
    for li, _lesson in enumerate(problem.lessons):
        for si, _slot in enumerate(slots):
            x[li, si] = model.NewBoolVar(f"x_{li}_{si}")

    # Each assumption literal stands for one named group of constraints. When
    # the model is infeasible, the literals CP-SAT needed are the explanation.
    groups: list[dict[str, Any]] = []
    literals: list[cp_model.IntVar] = []

    def group(description: dict[str, Any]) -> cp_model.IntVar | None:
        if not explain:
            return None
        literal = model.NewBoolVar(f"g_{len(groups)}")
        groups.append(description)
        literals.append(literal)
        return literal

    def add(constraint: Any, g: cp_model.IntVar | None) -> None:
        if g is not None:
            constraint.OnlyEnforceIf(g)

    def at_most_one(terms: list[Any], g: cp_model.IntVar | None, exactly: bool = False) -> None:
        if g is not None:
            model.Add(sum(terms) <= 1).OnlyEnforceIf(g)
        elif exactly:
            model.AddExactlyOne(terms)
        else:
            model.AddAtMostOne(terms)

    for li, lesson in enumerate(problem.lessons):
        g = group({"kind": "demand", "lessonIds": [lesson.id]})
        add(model.Add(sum(x[li, si] for si in range(len(slots))) == lesson.periods_per_week), g)

    by_section: dict[str, list[int]] = defaultdict(list)
    by_teacher: dict[str, list[int]] = defaultdict(list)
    by_room: dict[str, list[int]] = defaultdict(list)
    by_subject: dict[tuple[str, str], list[int]] = defaultdict(list)
    for li, lesson in enumerate(problem.lessons):
        by_section[lesson.section_id].append(li)
        if lesson.teacher_id:
            by_teacher[lesson.teacher_id].append(li)
        key = room_key(lesson.room)
        if key:
            by_room[key].append(li)
        if lesson.subject_id:
            by_subject[lesson.section_id, lesson.subject_id].append(li)

    week = len(slots)
    for section_id, lis in by_section.items():
        g = group({"kind": "section", "sectionId": section_id, "lessonIds": ids(problem, lis)})
        # A section whose lessons fill the week has a lesson in every slot.
        full = sum(problem.lessons[li].periods_per_week for li in lis) == week
        for si in range(week):
            at_most_one([x[li, si] for li in lis], g, exactly=full)

    for teacher_id, lis in by_teacher.items():
        g = group({"kind": "teacher", "teacherId": teacher_id, "lessonIds": ids(problem, lis)})
        for si in range(week):
            at_most_one([x[li, si] for li in lis], g)

        away = [si for si, slot in enumerate(slots) if slot in blocked_teacher.get(teacher_id, ())]
        if away:
            g = group({"kind": "unavailable", "teacherId": teacher_id, "lessonIds": ids(problem, lis)})
            for si in away:
                for li in lis:
                    add(model.Add(x[li, si] == 0), g)

    for room, lis in by_room.items():
        g = group({"kind": "room", "room": room, "lessonIds": ids(problem, lis)})
        taken = blocked_room.get(room, ())
        for si, slot in enumerate(slots):
            if slot in taken:
                add(model.Add(sum(x[li, si] for li in lis) == 0), g)
            else:
                at_most_one([x[li, si] for li in lis], g)

    day_slots = {d: [si for si, slot in enumerate(slots) if slot[0] == d] for d in problem.days}
    for (section_id, subject_id), lis in by_subject.items():
        g = group(
            {
                "kind": "spacing",
                "sectionId": section_id,
                "subjectId": subject_id,
                "maxPerDay": problem.max_per_day,
                "lessonIds": ids(problem, lis),
            }
        )
        for sis in day_slots.values():
            add(model.Add(sum(x[li, si] for li in lis for si in sis) <= problem.max_per_day), g)

    # The preference: nobody's busiest day is busier than it has to be. Only
    # when searching - explaining has to prove which rules collide, not rank weeks.
    busiest = []
    if not explain:
        for teacher_id, lis in by_teacher.items():
            peak = model.NewIntVar(0, len(problem.period_ids), f"peak_{teacher_id}")
            for sis in day_slots.values():
                model.Add(sum(x[li, si] for li in lis for si in sis) <= peak)
            busiest.append(peak)
        if busiest:
            model.Minimize(sum(busiest))

    if literals:
        model.AddAssumptions(literals)

    return Built(model=model, x=x, groups=groups, literals=literals, has_objective=bool(busiest))


def ids(problem: Problem, lis: list[int]) -> list[str]:
    return [problem.lessons[li].id for li in lis]


def blocked_slots(blocks: list[Block], period_ids: list[str]) -> dict[str, set[tuple[int, str]]]:
    """A block with no period is the whole day."""
    out: dict[str, set[tuple[int, str]]] = defaultdict(set)
    for b in blocks:
        for p in [b.period_id] if b.period_id else period_ids:
            out[b.key].add((b.day, p))
    return out


def arithmetic_conflicts(problem: Problem, slots: list[tuple[int, str]]) -> list[dict[str, Any]]:
    """
    The conflicts that are a matter of counting, found before any search.

    Each is certain - not a guess at what CP-SAT would find - and each names
    the numbers on both sides so the sentence the API writes can say "34
    periods into 30".
    """
    conflicts: list[dict[str, Any]] = []
    week = len(slots)
    days = len(problem.days)

    blocked_teacher = blocked_slots(problem.teacher_blocks, problem.period_ids)
    blocked_room = blocked_slots(problem.room_blocks, problem.period_ids)

    def total(lessons: list[Lesson]) -> int:
        return sum(lesson.periods_per_week for lesson in lessons)

    sections: dict[str, list[Lesson]] = defaultdict(list)
    teachers: dict[str, list[Lesson]] = defaultdict(list)
    rooms: dict[str, list[Lesson]] = defaultdict(list)
    subjects: dict[tuple[str, str], list[Lesson]] = defaultdict(list)
    for lesson in problem.lessons:
        sections[lesson.section_id].append(lesson)
        if lesson.teacher_id:
            teachers[lesson.teacher_id].append(lesson)
        key = room_key(lesson.room)
        if key:
            rooms[key].append(lesson)
        if lesson.subject_id:
            subjects[lesson.section_id, lesson.subject_id].append(lesson)

    for section_id, lessons in sections.items():
        if total(lessons) > week:
            conflicts.append(
                {
                    "kind": "section_overloaded",
                    "sectionId": section_id,
                    "needed": total(lessons),
                    "available": week,
                    "lessonIds": [lesson.id for lesson in lessons],
                }
            )

    for teacher_id, lessons in teachers.items():
        free = week - len(blocked_teacher.get(teacher_id, ()))
        if total(lessons) > free:
            conflicts.append(
                {
                    "kind": "teacher_overloaded",
                    "teacherId": teacher_id,
                    "needed": total(lessons),
                    "available": free,
                    "lessonIds": [lesson.id for lesson in lessons],
                }
            )

    for room, lessons in rooms.items():
        free = week - len(blocked_room.get(room, ()))
        if total(lessons) > free:
            conflicts.append(
                {
                    "kind": "room_overloaded",
                    "room": room,
                    "needed": total(lessons),
                    "available": free,
                    "lessonIds": [lesson.id for lesson in lessons],
                }
            )

    for (section_id, subject_id), lessons in subjects.items():
        ceiling = problem.max_per_day * days
        if total(lessons) > ceiling:
            conflicts.append(
                {
                    "kind": "spacing",
                    "sectionId": section_id,
                    "subjectId": subject_id,
                    "needed": total(lessons),
                    "available": ceiling,
                    "maxPerDay": problem.max_per_day,
                    "lessonIds": [lesson.id for lesson in lessons],
                }
            )

    return conflicts


def explain_core(involved: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """
    The groups CP-SAT needed to prove there is no week, as one conflict.

    Demand groups are folded in rather than listed: "these lessons must all be
    taught" is true of every timetable and naming it per lesson buries the
    rules that actually collide. What is reported is the rules - which
    teachers, sections, rooms, absences and spacing limits - and the lessons
    they bind.
    """
    rules = [g for g in involved if g["kind"] != "demand"]
    lesson_ids = sorted({lid for g in involved for lid in g.get("lessonIds", [])})
    return [
        {
            "kind": "combination",
            "rules": [{k: v for k, v in g.items() if k != "lessonIds"} for g in rules],
            "lessonIds": lesson_ids,
        }
    ]
