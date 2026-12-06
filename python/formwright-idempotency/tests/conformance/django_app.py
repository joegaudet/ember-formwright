"""The conformance app on Django, served by the threaded development server of Django.

    FW_IDEM_PROFILE=default uv run --frozen python -m tests.conformance.django_app 4321

With ``FW_IDEM_STORE=sql``, the store is :class:`DjangoStore` in the database
``fw_idem_python`` on the server of ``FW_IDEM_POSTGRES_URL``. The app creates the database
when it is missing, runs the migration, and deletes the old records at the start.
"""

from __future__ import annotations

import os
import time
from typing import Any
from urllib.parse import urlsplit

import django
from django.conf import settings
from django.http import HttpRequest, HttpResponse
from django.urls import re_path
from django.views.decorators.csrf import csrf_exempt

from formwright_idempotency.django.middleware import request_target
from formwright_idempotency.stores import MemoryStore

from .common import Handler, Reply, no_event, port, profile

DATABASE = "fw_idem_python"
"""The database of the SQL variant. The Python apps own it."""

handler = Handler()


def x_user(request: HttpRequest) -> str | None:
    """The scope hook: the ``X-User`` header is the user."""
    return request.headers.get("X-User")


def to_response(reply: Reply) -> HttpResponse:
    response = HttpResponse(reply.body, status=reply.status)
    for name, value in reply.headers:
        if name == "Set-Cookie":
            cookie, _, rest = value.partition("=")
            response.set_cookie(cookie, rest)
        else:
            response[name] = value
    return response


@csrf_exempt
def conformance(request: HttpRequest) -> HttpResponse:
    path, _ = request_target(request)
    routed = handler.route(path, str(request.META.get("QUERY_STRING") or ""))
    if routed is not None:
        return to_response(routed)
    count = handler.start(path)
    body = request.body
    delay = handler.delay(request.headers.get)
    if delay:
        time.sleep(delay)
    method = str(request.method)
    return to_response(handler.reply(count, method, path, request.headers.get, body))


urlpatterns = [re_path(r"", conformance)]


def _postgres() -> dict[str, Any]:
    url = urlsplit(os.environ["FW_IDEM_POSTGRES_URL"])
    database: dict[str, Any] = {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": DATABASE,
        "USER": url.username or "",
        "PASSWORD": url.password or "",
        "HOST": url.hostname or "",
        "PORT": str(url.port or ""),
        "OPTIONS": {"pool": {"min_size": 2, "max_size": 16}},
    }
    import psycopg

    server = url._replace(path="/postgres").geturl()
    with psycopg.connect(server, autocommit=True) as connection:
        found = connection.execute("SELECT 1 FROM pg_database WHERE datname = %s", [DATABASE])
        if found.fetchone() is None:
            connection.execute(f'CREATE DATABASE "{DATABASE}"')
    return database


def configure() -> None:
    sql = os.environ.get("FW_IDEM_STORE") == "sql"
    settings.configure(
        DEBUG=False,
        SECRET_KEY="formwright-idempotency-conformance",
        ALLOWED_HOSTS=["127.0.0.1", "localhost"],
        ROOT_URLCONF=__name__,
        INSTALLED_APPS=["formwright_idempotency.django"] if sql else [],
        DATABASES={"default": _postgres()} if sql else {},
        MIDDLEWARE=["formwright_idempotency.django.IdempotencyMiddleware"],
        FORMWRIGHT_IDEMPOTENCY={
            "STORE": "formwright_idempotency.stores.DjangoStore" if sql else MemoryStore(),
            "SCOPE": x_user,
            "ON_EVENT": no_event,
            **profile(),
        },
        LOGGING={
            "version": 1,
            "disable_existing_loggers": False,
            "loggers": {
                "django.request": {"level": "CRITICAL"},
                "django.server": {"level": "CRITICAL"},
            },
        },
    )
    django.setup()
    if sql:
        from django.core.management import call_command

        from formwright_idempotency.django.models import IdempotencyRecord

        call_command("migrate", verbosity=0)
        IdempotencyRecord.objects.all().delete()


def main() -> None:
    configure()
    from django.core.servers.basehttp import run
    from django.core.wsgi import get_wsgi_application

    run("127.0.0.1", port(4321), get_wsgi_application(), threading=True)


if __name__ == "__main__":
    main()
