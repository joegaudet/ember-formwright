"""The services of the tests and the Django settings.

The Redis tests run when FW_IDEM_REDIS_URL is set, and the Postgres tests when
FW_IDEM_POSTGRES_URL is set. Each test run uses its own Redis key prefix and its own Postgres
schema, and removes them at the end. With no variable, the store suite runs the memory and
SQLite stores only.
"""

from __future__ import annotations

import os
import tempfile
import uuid
from pathlib import Path

import django
from django.conf import settings

REDIS_URL = os.environ.get("FW_IDEM_REDIS_URL") or None
POSTGRES_URL = os.environ.get("FW_IDEM_POSTGRES_URL") or None

RUN = uuid.uuid4().hex[:12]
"""The id of this test run, in the Redis prefix and in the Postgres schema."""

REDIS_PREFIX = f"fw-idem-python-test:{RUN}:"
POSTGRES_SCHEMA = f"fw_idem_test_{RUN}"

_SQLITE = Path(tempfile.mkdtemp(prefix="fw-idem-")) / "django.sqlite3"


def sqlalchemy_postgres_url(url: str, driver: str = "psycopg") -> str:
    """The SQLAlchemy URL of a postgres:// URL."""
    scheme, rest = url.split("://", 1)
    del scheme
    return f"postgresql+{driver}://{rest}"


def _django_databases() -> dict[str, dict[str, object]]:
    databases: dict[str, dict[str, object]] = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": str(_SQLITE),
            "OPTIONS": {"timeout": 30},
        }
    }
    if POSTGRES_URL:
        from urllib.parse import urlsplit

        url = urlsplit(POSTGRES_URL)
        databases["postgres"] = {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": url.path.lstrip("/"),
            "USER": url.username or "",
            "PASSWORD": url.password or "",
            "HOST": url.hostname or "",
            "PORT": str(url.port or ""),
            "OPTIONS": {"options": f"-c search_path={POSTGRES_SCHEMA}"},
        }
    return databases


def configure_django() -> None:
    """Configure Django one time for the whole test run."""
    if settings.configured:
        return
    settings.configure(
        DEBUG=False,
        SECRET_KEY="formwright-idempotency-tests",
        ALLOWED_HOSTS=["testserver", "127.0.0.1", "localhost"],
        INSTALLED_APPS=["formwright_idempotency.django"],
        DATABASES=_django_databases(),
        ROOT_URLCONF="tests.django_urls",
        MIDDLEWARE=[],
        USE_TZ=True,
        DEFAULT_AUTO_FIELD="django.db.models.BigAutoField",
        LOGGING_CONFIG=None,
    )
    django.setup()
