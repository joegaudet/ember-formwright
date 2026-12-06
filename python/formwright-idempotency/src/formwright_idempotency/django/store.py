"""The SQL store on the Django ORM."""

from __future__ import annotations

import json
import time
from collections.abc import Callable
from typing import Any

from django.db import IntegrityError, transaction

from ..store import Claim, Claimed, Completed, InFlight, SavedResponse
from ..stores.memory import ms, new_token

_ATTEMPTS = 5
_FIELDS = ("fingerprint", "state", "status", "headers", "body")


class DjangoStore:
    """A store in the database of a Django app, through the ORM.

    Add ``"formwright_idempotency.django"`` to ``INSTALLED_APPS`` and run ``migrate``: the
    migration makes the table ``idempotency_records``. A claim inserts the record, in a
    savepoint when a transaction is open. After a duplicate key, an
    ``UPDATE ... WHERE expires_at < now`` takes over an expired record. Each step is atomic, on
    each database that Django supports.

    :param using: The alias of the database. The default is ``default``.
    :param now: The clock, in seconds since the epoch. The default is :func:`time.time`.
    """

    def __init__(self, *, using: str = "default", now: Callable[[], float] = time.time) -> None:
        from .models import IdempotencyRecord

        self.using = using
        self._now = now
        self._records = IdempotencyRecord.objects.using(using)

    def _in_flight(self, fingerprint: str, token: str, expires: int) -> dict[str, Any]:
        return {
            "fingerprint": fingerprint,
            "state": "in-flight",
            "token": token,
            "status": None,
            "headers": "[]",
            "body": None,
            "expires_at": expires,
        }

    def _insert(self, store_key: str, values: dict[str, Any]) -> None:
        # In autocommit mode, the INSERT is one statement. In a transaction, a savepoint keeps
        # the transaction usable after a duplicate key.
        if transaction.get_connection(self.using).in_atomic_block:
            with transaction.atomic(using=self.using):
                self._records.create(store_key=store_key, **values)
        else:
            self._records.create(store_key=store_key, **values)

    def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """See :meth:`formwright_idempotency.IdempotencyStore.claim`."""
        for _ in range(_ATTEMPTS):
            now = ms(self._now())
            token = new_token()
            values = self._in_flight(fingerprint, token, now + ms(lock_timeout))
            try:
                self._insert(store_key, values)
                return Claimed(token)
            except IntegrityError:
                pass
            expired = self._records.filter(store_key=store_key, expires_at__lt=now)
            if expired.update(**values) == 1:
                return Claimed(token)
            row = self._records.filter(store_key=store_key).values(*_FIELDS).first()
            if row is not None:
                return _claim_of(row)
        raise RuntimeError(f"could not claim {store_key} in {_ATTEMPTS} attempts")

    def complete(self, store_key: str, token: str, response: SavedResponse, ttl: float) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.complete`."""
        self._records.filter(store_key=store_key, token=token, state="in-flight").update(
            state="completed",
            status=response.status,
            headers=json.dumps([[name, value] for name, value in response.headers]),
            body=response.body,
            expires_at=ms(self._now()) + ms(ttl),
        )

    def release(self, store_key: str, token: str) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.release`."""
        self._records.filter(store_key=store_key, token=token, state="in-flight").delete()

    def purge(self) -> int:
        """Delete each expired record. ``manage.py purge_idempotency_records`` calls it.

        :returns: The number of deleted records.
        """
        deleted, _ = self._records.filter(expires_at__lt=ms(self._now())).delete()
        return int(deleted)


def _claim_of(row: dict[str, Any]) -> Claim:
    if row["state"] != "completed":
        return InFlight(row["fingerprint"])
    headers = tuple((str(name), str(value)) for name, value in json.loads(row["headers"] or "[]"))
    body = bytes(row["body"]) if row["body"] is not None else b""
    return Completed(row["fingerprint"], SavedResponse(int(row["status"]), headers, body))
