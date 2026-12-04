"""The Formwright idempotency middlewares for Python.

One engine of the Formwright Idempotency Protocol, in a sync and an async form, with
middleware for ASGI (FastAPI, Starlette), WSGI (Flask) and Django, and three kinds of store:
memory, Redis and SQL.
"""

from __future__ import annotations

from .engine import (
    AsyncEngineRequest,
    AsyncIdempotencyEngine,
    Begin,
    EngineRequest,
    EventType,
    IdempotencyEngine,
    IdempotencyEvent,
    Pass,
    Proceed,
    Required,
    Respond,
    Seconds,
    Ticket,
    log_event,
)
from .fingerprint import boundary_of, fingerprint, multipart_parts
from .key import IDEMPOTENCY_HEADER, KEY_PATTERN, KeyResult, parse_key
from .problems import PROBLEM_TYPE_BASE, PROBLEMS, ProblemDetails, ProblemName, problem_response
from .response import (
    DEFAULTS,
    NEVER_SAVED_HEADERS,
    REPLAYED_HEADER,
    SAVED_HEADERS,
    Defaults,
    fits_response_limit,
    save_decision,
    saved_headers,
)
from .scope import default_scope, sha256_hex, store_key
from .store import (
    AsyncIdempotencyStore,
    Claim,
    Claimed,
    Completed,
    IdempotencyStore,
    InFlight,
    SavedResponse,
)

PROTOCOL_VERSION = 1
"""The version of the Idempotency Protocol that this package follows (protocol/VERSION)."""

__all__ = [
    "DEFAULTS",
    "IDEMPOTENCY_HEADER",
    "KEY_PATTERN",
    "NEVER_SAVED_HEADERS",
    "PROBLEMS",
    "PROBLEM_TYPE_BASE",
    "PROTOCOL_VERSION",
    "REPLAYED_HEADER",
    "SAVED_HEADERS",
    "AsyncEngineRequest",
    "AsyncIdempotencyEngine",
    "AsyncIdempotencyStore",
    "Begin",
    "Claim",
    "Claimed",
    "Completed",
    "Defaults",
    "EngineRequest",
    "EventType",
    "IdempotencyEngine",
    "IdempotencyEvent",
    "IdempotencyStore",
    "InFlight",
    "KeyResult",
    "Pass",
    "ProblemDetails",
    "ProblemName",
    "Proceed",
    "Required",
    "Respond",
    "SavedResponse",
    "Seconds",
    "Ticket",
    "boundary_of",
    "default_scope",
    "fingerprint",
    "fits_response_limit",
    "log_event",
    "multipart_parts",
    "parse_key",
    "problem_response",
    "save_decision",
    "saved_headers",
    "sha256_hex",
    "store_key",
]
