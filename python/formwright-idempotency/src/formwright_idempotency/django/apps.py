"""The Django app of the Django store: its model and its migration."""

from __future__ import annotations

from django.apps import AppConfig


class IdempotencyConfig(AppConfig):
    """Add ``"formwright_idempotency.django"`` to ``INSTALLED_APPS`` to use the Django store."""

    name = "formwright_idempotency.django"
    label = "formwright_idempotency"
    verbose_name = "Formwright idempotency"
    default_auto_field = "django.db.models.BigAutoField"
