"""``manage.py purge_idempotency_records``: delete the expired records of the Django store."""

from __future__ import annotations

from typing import Any

from django.core.management.base import BaseCommand, CommandParser

from ...store import DjangoStore


class Command(BaseCommand):
    help = "Delete the expired records of the Formwright idempotency Django store."

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--database", default="default", help="The database alias.")

    def handle(self, *args: Any, **options: Any) -> None:
        deleted = DjangoStore(using=options["database"]).purge()
        self.stdout.write(f"Deleted {deleted} expired idempotency records.")
