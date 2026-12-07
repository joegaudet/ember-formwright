"""The four problems (protocol FR-7, vectors: problems.json)."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from typing import Literal

from .store import SavedResponse

PROBLEM_TYPE_BASE = "https://ember-workbench.dev/formwright/guide/going-further/idempotency.md"
"""The base of each problem type: the guide page."""

ProblemName = Literal["missing-key", "invalid-key", "in-progress", "key-reused"]
"""The name of a problem of the protocol."""


@dataclass(frozen=True, slots=True)
class ProblemDetails:
    """An RFC 9457 problem body."""

    type: str
    """A link to the guide section of the problem."""
    title: str
    """The title of the draft example."""
    status: int
    """The HTTP status."""
    detail: str
    """The detail of the draft example."""


def _problem(name: ProblemName, status: int, title: str, detail: str) -> ProblemDetails:
    return ProblemDetails(f"{PROBLEM_TYPE_BASE}#{name}", title, status, detail)


PROBLEMS: dict[ProblemName, ProblemDetails] = {
    "missing-key": _problem(
        "missing-key",
        400,
        "Idempotency-Key is missing",
        "This operation is idempotent and it requires correct usage of Idempotency Key.",
    ),
    "invalid-key": _problem(
        "invalid-key",
        400,
        "Idempotency-Key is not valid",
        'An Idempotency-Key is a string of 16 to 255 characters from A-Z, a-z, 0-9, ".", "_", ":"'
        ' and "-".',
    ),
    "in-progress": _problem(
        "in-progress",
        409,
        "A request is outstanding for this Idempotency-Key",
        "A request with the same Idempotency-Key for the same operation is being processed or is"
        " outstanding.",
    ),
    "key-reused": _problem(
        "key-reused",
        422,
        "Idempotency-Key is already used",
        "This operation is idempotent and it requires correct usage of Idempotency Key."
        " Idempotency Key must not be reused across different payloads of this operation.",
    ),
}
"""The four problems. The title and the detail of missing-key, in-progress and key-reused are the
text of draft-ietf-httpapi-idempotency-key-header-09, section 2.7."""


def _render(name: ProblemName) -> SavedResponse:
    details = PROBLEMS[name]
    headers = [("content-type", "application/problem+json"), ("content-language", "en")]
    if name == "in-progress":
        headers.append(("retry-after", "1"))
    body = json.dumps(asdict(details), separators=(",", ":")).encode("utf-8")
    return SavedResponse(details.status, tuple(headers), body)


_RESPONSES: dict[ProblemName, SavedResponse] = {name: _render(name) for name in PROBLEMS}


def problem_response(name: ProblemName) -> SavedResponse:
    """Return the response of a problem.

    It has its status, ``application/problem+json``, ``Content-Language: en``,
    ``Retry-After: 1`` for in-progress, and the JSON body.
    """
    return _RESPONSES[name]
