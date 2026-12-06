"""The store contract (protocol FR-8): one interface for each store, sync and async."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import ClassVar, Literal, Protocol, runtime_checkable


@dataclass(frozen=True, slots=True)
class SavedResponse:
    """A response as the store keeps it and as the middleware replays it."""

    status: int
    """The HTTP status."""
    headers: tuple[tuple[str, str], ...] = field(default=())
    """The kept headers: lower-case names, in the order of the response."""
    body: bytes = b""
    """The body. It is empty when the response was over ``max_response_bytes``."""


@dataclass(frozen=True, slots=True)
class Claimed:
    """The caller owns the record and runs the handler."""

    outcome: ClassVar[Literal["claimed"]] = "claimed"
    token: str
    """The token of the claim. Only its holder can complete or release the record."""


@dataclass(frozen=True, slots=True)
class InFlight:
    """Another request runs the handler now."""

    outcome: ClassVar[Literal["in-flight"]] = "in-flight"
    fingerprint: str
    """The fingerprint of the request that holds the record."""


@dataclass(frozen=True, slots=True)
class Completed:
    """A request finished, and the store has its response."""

    outcome: ClassVar[Literal["completed"]] = "completed"
    fingerprint: str
    """The fingerprint of the request that made the record."""
    response: SavedResponse
    """The response to replay."""


Claim = Claimed | InFlight | Completed
"""The result of :meth:`IdempotencyStore.claim`."""


@runtime_checkable
class IdempotencyStore(Protocol):
    """The place that keeps the records, with blocking calls.

    ``claim`` is atomic. ``complete`` and ``release`` act only when the record is in flight and
    the token of the caller matches, so a request whose lock expired cannot overwrite a newer
    one. Each time is in seconds. A record is live until its expiry time, and that time
    included.
    """

    def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """Claim the record of a store key.

        With no live record, write an in-flight record that expires after ``lock_timeout``, and
        return :class:`Claimed` with its token. Else return :class:`InFlight` or
        :class:`Completed`.
        """
        ...

    def complete(self, store_key: str, token: str, response: SavedResponse, ttl: float) -> None:
        """Save the response of a claimed record. The record then expires after ``ttl``."""
        ...

    def release(self, store_key: str, token: str) -> None:
        """Delete a claimed record, so that the next request runs the handler."""
        ...


@runtime_checkable
class AsyncIdempotencyStore(Protocol):
    """The same contract as :class:`IdempotencyStore`, with coroutines, for asyncio."""

    async def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """Claim the record of a store key. See :meth:`IdempotencyStore.claim`."""
        ...

    async def complete(
        self, store_key: str, token: str, response: SavedResponse, ttl: float
    ) -> None:
        """Save the response of a claimed record. See :meth:`IdempotencyStore.complete`."""
        ...

    async def release(self, store_key: str, token: str) -> None:
        """Delete a claimed record. See :meth:`IdempotencyStore.release`."""
        ...
