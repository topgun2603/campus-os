"""
The solver over HTTP.

Beside the API rather than inside it, as the blueprint places every Python
technique: OR-Tools has no maintained Node binding, and CP-SAT is the kind of
CPU-bound work that should not share an event loop with requests.

It has no database credentials and no tenant. The API sends ids and numbers
and receives ids and slots; the proposal it writes, the names in the
explanation and the commit a human makes are all the API's. A solver that
could write a timetable_entry would be a model with a path to the grid, which
is the one thing "AI proposes, a human commits" forbids.

    uvicorn solver.app:app --port 8090
"""

from __future__ import annotations

from typing import Any, Literal

from fastapi import FastAPI
from pydantic import BaseModel, Field

from .timetable import MAX_TIME_LIMIT_SECONDS, parse, solve

app = FastAPI(title="Campus OS timetable solver", version="0.1.0")


class LessonIn(BaseModel):
    id: str
    sectionId: str
    subjectId: str | None = None
    teacherId: str | None = None
    room: str | None = None
    periodsPerWeek: int = Field(ge=1, le=60)


class TeacherBlockIn(BaseModel):
    teacherId: str
    day: int = Field(ge=1, le=7)
    periodId: str | None = None


class RoomBlockIn(BaseModel):
    room: str
    day: int = Field(ge=1, le=7)
    periodId: str | None = None


class ProblemIn(BaseModel):
    days: list[int] = Field(min_length=1, max_length=7)
    periodIds: list[str] = Field(min_length=1, max_length=20)
    lessons: list[LessonIn] = Field(max_length=5000)
    teacherBlocks: list[TeacherBlockIn] = Field(default_factory=list, max_length=20000)
    roomBlocks: list[RoomBlockIn] = Field(default_factory=list, max_length=20000)
    maxPerDay: int = Field(default=2, ge=1, le=20)
    timeLimitSeconds: float = Field(default=10.0, gt=0, le=MAX_TIME_LIMIT_SECONDS)
    workers: int = Field(default=8, ge=1, le=32)


class SolveOut(BaseModel):
    status: Literal["optimal", "feasible", "infeasible", "timeout"]
    assignments: list[dict[str, Any]] | None = None
    conflicts: list[dict[str, Any]] | None = None
    objective: int | None = None
    message: str | None = None
    wallSeconds: float


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/solve", response_model=SolveOut, response_model_exclude_none=True)
def solve_route(problem: ProblemIn) -> dict[str, Any]:
    # A plain def, so FastAPI runs it in its thread pool: a ten-second solve
    # must not stop /health answering.
    return solve(parse(problem.model_dump()))
