"""The parse of the Idempotency-Key header (protocol FR-1, vectors: keys.json)."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

IDEMPOTENCY_HEADER = "Idempotency-Key"
"""The name of the request header."""

KEY_PATTERN = re.compile(r"^[A-Za-z0-9._:-]{16,255}$")
"""The published format of a key: 16 to 255 characters from A-Z, a-z, 0-9, ".", "_", ":" and "-".
A UUID matches it."""

_QUOTED = re.compile(r'"([^"\\]*)"')
_TRIM = " \t"


@dataclass(frozen=True, slots=True)
class KeyResult:
    """The result of :func:`parse_key`. ``key`` is set only when ``result`` is ``valid``."""

    result: Literal["valid", "missing", "invalid"]
    key: str | None = None


_MISSING = KeyResult("missing")
_INVALID = KeyResult("invalid")


def parse_key(header: str | None) -> KeyResult:
    """Read the value of the Idempotency-Key header.

    The value is a Structured Field string (``"8e03978e-…"``) or, as Stripe clients send it, a
    bare token.

    :param header: The field value after the framework joins repeated lines, or ``None`` when
        the request has no such header.
    :returns: ``valid`` with the key, ``missing`` for no value, or ``invalid``.
    """
    if header is None:
        return _MISSING
    value = header.strip(_TRIM)
    if value == "":
        return _MISSING
    quoted = _QUOTED.fullmatch(value)
    candidate = quoted.group(1) if quoted else value
    # fullmatch, so that a line feed at the end does not pass the "$" of the pattern.
    if KEY_PATTERN.fullmatch(candidate):
        return KeyResult("valid", candidate)
    return _INVALID
