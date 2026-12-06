"""Shared fixtures of the tests. tests/support.py has the services and the Django settings."""

from __future__ import annotations

import sys
from collections.abc import Iterator

import pytest

from .support import POSTGRES_SCHEMA, POSTGRES_URL, REDIS_PREFIX, REDIS_URL, configure_django

configure_django()

# millwork-fastapi needs Python 3.11 or later. uv does not install it on Python 3.10.
collect_ignore = ["test_asgi_millwork.py"] if sys.version_info < (3, 11) else []


@pytest.fixture(scope="session")
def postgres_schema() -> Iterator[str]:
    """A Postgres schema for this run, dropped at the end."""
    assert POSTGRES_URL
    import psycopg

    with psycopg.connect(POSTGRES_URL, autocommit=True) as connection:
        connection.execute(f'CREATE SCHEMA "{POSTGRES_SCHEMA}"')
    try:
        yield POSTGRES_SCHEMA
    finally:
        with psycopg.connect(POSTGRES_URL, autocommit=True) as connection:
            connection.execute(f'DROP SCHEMA "{POSTGRES_SCHEMA}" CASCADE')


@pytest.fixture(scope="session")
def django_databases(request: pytest.FixtureRequest) -> list[str]:
    """Run the migrations of the app on each Django database, one time."""
    from django.core.management import call_command

    aliases = ["default"]
    if POSTGRES_URL:
        request.getfixturevalue("postgres_schema")
        aliases.append("postgres")
    for alias in aliases:
        call_command("migrate", database=alias, verbosity=0)
    return aliases


@pytest.fixture(scope="session", autouse=True)
def _remove_redis_keys() -> Iterator[None]:
    yield
    if REDIS_URL:
        import redis

        client = redis.Redis.from_url(REDIS_URL)
        keys = list(client.scan_iter(match=f"{REDIS_PREFIX}*", count=1000))
        if keys:
            client.delete(*keys)
        client.close()
