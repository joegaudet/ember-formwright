"""The model of the Django store: the table ``idempotency_records``."""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from django.db import models

if TYPE_CHECKING:
    _CharField = models.CharField[str, str]
else:
    _CharField = models.CharField


class FixedCharField(_CharField):
    """A ``char(n)`` column: the store key and the fingerprint are 64 hex characters."""

    def db_type(self, connection: Any) -> str:
        return f"char({self.max_length})"


class IdempotencyRecord(models.Model):
    """One record of the protocol. ``expires_at`` is in epoch milliseconds: the lock expiry
    while the record is in flight, and the record expiry when it is completed."""

    store_key = FixedCharField(primary_key=True, max_length=64)
    fingerprint = FixedCharField(max_length=64)
    state: models.CharField[str, str] = models.CharField(max_length=16)
    token: models.CharField[str, str] = models.CharField(max_length=64)
    status: models.IntegerField[int | None, int | None] = models.IntegerField(null=True)
    headers: models.TextField[str, str] = models.TextField(default="[]")
    body: models.BinaryField[bytes | None, bytes | None] = models.BinaryField(null=True)
    expires_at: models.BigIntegerField[int, int] = models.BigIntegerField(db_index=True)

    class Meta:
        app_label = "formwright_idempotency"
        db_table = "idempotency_records"

    def __str__(self) -> str:
        return f"{self.store_key} ({self.state})"
