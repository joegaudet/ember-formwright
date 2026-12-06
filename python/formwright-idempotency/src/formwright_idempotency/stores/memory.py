"""A store in the memory of one process."""

from __future__ import annotations

import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass

from ..store import Claim, Claimed, Completed, InFlight, SavedResponse

_SWEEP_EVERY = 1_000


def ms(seconds: float) -> int:
    """Return a time in seconds as whole milliseconds."""
    return round(seconds * 1000)


def new_token() -> str:
    """Return a new random claim token."""
    return str(uuid.uuid4())


@dataclass(slots=True)
class _Entry:
    fingerprint: str
    token: str
    expires: int
    response: SavedResponse | None = None


class MemoryStore:
    """A store in the memory of one process, safe for threads.

    A lock makes each claim atomic. Use it for tests, and for an app with one process: the
    Django and Flask development servers, or one Uvicorn worker. A server that forks worker
    processes needs the Redis store or a SQL store.

    :param now: The clock, in seconds. Tests give a fake one. The default is
        :func:`time.monotonic`.
    """

    def __init__(self, *, now: Callable[[], float] = time.monotonic) -> None:
        self._now = now
        self._records: dict[str, _Entry] = {}
        self._lock = threading.Lock()
        self._last_sweep = ms(now())

    def __len__(self) -> int:
        """The number of records, also the expired ones that a sweep did not drop yet."""
        return len(self._records)

    def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """See :meth:`formwright_idempotency.IdempotencyStore.claim`."""
        with self._lock:
            now = ms(self._now())
            self._sweep(now)
            entry = self._records.get(store_key)
            if entry is not None and entry.expires >= now:
                if entry.response is None:
                    return InFlight(entry.fingerprint)
                return Completed(entry.fingerprint, entry.response)
            token = new_token()
            self._records[store_key] = _Entry(fingerprint, token, now + ms(lock_timeout))
            return Claimed(token)

    def complete(self, store_key: str, token: str, response: SavedResponse, ttl: float) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.complete`."""
        with self._lock:
            entry = self._records.get(store_key)
            if entry is not None and entry.response is None and entry.token == token:
                entry.response = response
                entry.expires = ms(self._now()) + ms(ttl)

    def release(self, store_key: str, token: str) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.release`."""
        with self._lock:
            entry = self._records.get(store_key)
            if entry is not None and entry.response is None and entry.token == token:
                del self._records[store_key]

    def _sweep(self, now: int) -> None:
        if now - self._last_sweep < _SWEEP_EVERY:
            return
        self._last_sweep = now
        expired = [key for key, entry in self._records.items() if entry.expires < now]
        for key in expired:
            del self._records[key]


class AsyncMemoryStore:
    """The memory store for asyncio: the ASGI middleware and :class:`AsyncIdempotencyEngine`.

    No call waits, so a claim is atomic in one event loop. It also holds the lock of
    :class:`MemoryStore`, so two event loops in two threads can share it.

    :param now: The clock, in seconds. The default is :func:`time.monotonic`.
    """

    def __init__(self, *, now: Callable[[], float] = time.monotonic) -> None:
        self.sync = MemoryStore(now=now)
        """The blocking store that holds the records."""

    def __len__(self) -> int:
        """The number of records, also the expired ones that a sweep did not drop yet."""
        return len(self.sync)

    async def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """See :meth:`formwright_idempotency.IdempotencyStore.claim`."""
        return self.sync.claim(store_key, fingerprint, lock_timeout)

    async def complete(
        self, store_key: str, token: str, response: SavedResponse, ttl: float
    ) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.complete`."""
        self.sync.complete(store_key, token, response, ttl)

    async def release(self, store_key: str, token: str) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.release`."""
        self.sync.release(store_key, token)
