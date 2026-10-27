"""The service's source writes ai_proposal and no other table. S4-AI-02.

Three layers hold "the AI service writes ai_proposal and nothing else": the
role's grants (0055, walked by db/test/ai-proposal.test.mjs), the role check
at start-up (store.check_role), and this - every SQL statement in this
package's source. A statement that writes anything else would be refused by
the database, but it should never get that far: the API's confirm route
(PATCH /ai/proposals/:id/confirm) is the only path from a proposal to marks,
money or a student record, and a second path written here is the bug.

The scan reads string constants rather than lines, through the AST, so that
a docstring saying "this role cannot UPDATE the table" is not mistaken for a
statement that does.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

import ai_gateway

PACKAGE = Path(ai_gateway.__file__).parent

WRITE = re.compile(
    r"\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|TRUNCATE(?:\s+TABLE)?|MERGE\s+INTO|COPY)\s+"
    r"(?:ONLY\s+)?([A-Za-z_][A-Za-z0-9_.\"]*)",
)
SQL_START = re.compile(
    r"^\s*(WITH|INSERT|UPDATE|DELETE|TRUNCATE|MERGE|COPY|SELECT)\b", re.IGNORECASE
)


def _docstrings(tree: ast.AST) -> set[int]:
    """The ids of the string nodes that are docstrings, to leave out."""
    found: set[int] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef):
            body = node.body
            if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant):
                found.add(id(body[0].value))
    return found


def _sql(path: Path) -> list[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"))
    skip = _docstrings(tree)
    out: list[str] = []
    for node in ast.walk(tree):
        if id(node) in skip:
            continue
        if isinstance(node, ast.Constant) and isinstance(node.value, str):
            if SQL_START.match(node.value):
                out.append(node.value)
        elif isinstance(node, ast.JoinedStr):
            # An f-string: its literal parts, joined, are the statement's shape.
            text = "".join(
                part.value
                for part in node.values
                if isinstance(part, ast.Constant) and isinstance(part.value, str)
            )
            if SQL_START.match(text):
                out.append(text)
    return out


def written_tables() -> dict[str, set[str]]:
    by_file: dict[str, set[str]] = {}
    for path in sorted(PACKAGE.rglob("*.py")):
        for statement in _sql(path):
            for match in WRITE.finditer(statement):
                by_file.setdefault(path.name, set()).add(match.group(2).strip('"').lower())
    return by_file


def test_the_scan_finds_the_one_write_it_should() -> None:
    # If this fails the scan is blind, and the test below proves nothing.
    assert written_tables().get("store.py") == {"ai_proposal"}


def test_no_statement_in_the_service_writes_anything_but_ai_proposal() -> None:
    tables = set().union(*written_tables().values())
    assert tables == {"ai_proposal"}, (
        "The AI service writes ai_proposal and nothing else (CLAUDE.md, migration 0055). "
        "A model's output reaches marks, money or a student record only through the API's "
        f"PATCH /ai/proposals/:id/confirm. Found writes to: {sorted(tables)}"
    )


def test_the_service_never_decides_a_proposal() -> None:
    # Deciding is an UPDATE of ai_proposal, which the role cannot make and the
    # source must not try: no statement here moves a proposal's status.
    for path in sorted(PACKAGE.rglob("*.py")):
        for statement in _sql(path):
            assert not re.search(r"\bUPDATE\s+ai_proposal\b", statement, re.IGNORECASE), path.name
