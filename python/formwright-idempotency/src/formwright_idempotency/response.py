"""What the middleware keeps of a response (protocol FR-5 and FR-6, vectors: response.json)."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True, slots=True)
class Defaults:
    """The defaults of the options. Each time is in seconds."""

    methods: tuple[str, ...] = ("POST", "PATCH")
    """The methods that the middleware protects."""
    ttl: float = 86_400
    """How long a completed record stays: 24 hours."""
    lock_timeout: float = 60
    """How long an in-flight record stays: 60 seconds."""
    max_body_bytes: int = 10_485_760
    """A bigger request body passes with no protection: 10 MiB."""
    max_response_bytes: int = 1_048_576
    """A bigger response is replayed with an empty body: 1 MiB."""


DEFAULTS = Defaults()
"""The defaults of the options."""

SAVED_HEADERS: tuple[str, ...] = (
    "content-type",
    "content-language",
    "location",
    "etag",
    "last-modified",
    "cache-control",
    "link",
)
"""The response headers that a record keeps. ``save_headers`` adds more."""

NEVER_SAVED_HEADERS: tuple[str, ...] = ("set-cookie", "content-length", "transfer-encoding")
"""The response headers that a record never keeps, also when ``save_headers`` names them."""

REPLAYED_HEADER: tuple[str, str] = ("Idempotent-Replayed", "true")
"""The header that marks a replay."""


def save_decision(status: int, save_server_errors: bool = False) -> Literal["save", "release"]:
    """Return what the middleware does with a record after the handler.

    A 5xx, a 408, a 425 and a 429 release the record, so that a retry runs the handler again.
    Each other status is saved.

    :param status: The status of the handler response.
    :param save_server_errors: Save a 5xx too, as Stripe does.
    """
    if status in (408, 425, 429):
        return "release"
    if status >= 500 and not save_server_errors:
        return "release"
    return "save"


def saved_headers(
    headers: Iterable[tuple[str, str]], save_headers: Iterable[str] = ()
) -> list[tuple[str, str]]:
    """Return the headers that a record keeps, from the headers of a response.

    :param headers: The name and the value of each response header.
    :param save_headers: More names to keep, in any case.
    :returns: The kept headers, with lower-case names, in the order of the response.
    """
    keep = {*SAVED_HEADERS, *(name.lower() for name in save_headers)}
    keep.difference_update(NEVER_SAVED_HEADERS)
    kept: list[tuple[str, str]] = []
    for name, value in headers:
        lower = name.lower()
        if lower in keep:
            kept.append((lower, value))
    return kept


def fits_response_limit(size: int, max_response_bytes: int) -> bool:
    """Return ``True`` when a record keeps a body of ``size`` bytes: at the limit or under it."""
    return size <= max_response_bytes
