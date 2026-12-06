"""The parts of FR-10 that each conformance app shares: the profiles and the handler.

This is the Python form of ``packages/idempotency-conformance/src/app.ts``.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import threading
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any
from urllib.parse import SplitResult, parse_qs, urlsplit

from formwright_idempotency import IdempotencyEvent

PROFILES: dict[str, dict[str, Any]] = {
    "default": {"required": ["/required"]},
    "custom": {
        "methods": ["POST", "PATCH", "PUT"],
        "required": True,
        "ttl": 2.0,
        "lock_timeout": 2.0,
        "save_server_errors": True,
        "max_body_bytes": 2048,
        "max_response_bytes": 1024,
        "save_headers": ["X-Saved"],
    },
}
"""The middleware options of each profile. Each time is in seconds."""

METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
"""The methods of the catch-all route of each app."""

DATABASE = "fw_idem_python"
"""The database of the SQL apps, on the server of ``FW_IDEM_POSTGRES_URL``. The Python apps own
it."""


def profile() -> dict[str, Any]:
    """The options of the profile in ``FW_IDEM_PROFILE``. The default is ``default``."""
    name = os.environ.get("FW_IDEM_PROFILE") or "default"
    if name not in PROFILES:
        raise SystemExit(f"FW_IDEM_PROFILE must be default or custom, not {name}")
    return dict(PROFILES[name])


def port(default: int) -> int:
    """The port in the first argument."""
    return int(sys.argv[1]) if len(sys.argv) > 1 else default


def postgres_url() -> SplitResult:
    """The URL of :data:`DATABASE` on the server of ``FW_IDEM_POSTGRES_URL``. The database is
    created when it is missing."""
    import psycopg

    url = urlsplit(os.environ["FW_IDEM_POSTGRES_URL"])
    server = url._replace(path="/postgres").geturl()
    with psycopg.connect(server, autocommit=True) as connection:
        found = connection.execute("SELECT 1 FROM pg_database WHERE datname = %s", [DATABASE])
        if found.fetchone() is None:
            connection.execute(f'CREATE DATABASE "{DATABASE}"')
    return url._replace(path=f"/{DATABASE}")


def no_event(event: IdempotencyEvent) -> None:
    """The conformance apps write no log line for an event."""


class Thrown(Exception):
    """The exception that ``X-Respond-Throw`` asks for."""


@dataclass(frozen=True)
class Reply:
    """The status, the headers and the body of a response of the handler."""

    status: int
    headers: list[tuple[str, str]]
    body: bytes


def _json(value: object) -> bytes:
    return json.dumps(value, separators=(",", ":")).encode()


class Handler:
    """The handler of a conformance app. It counts each call for each path, and answers as
    the ``X-Respond-*`` request headers ask. The path is the raw path of the request.
    """

    def __init__(self) -> None:
        self.counts: dict[str, int] = {}
        self.lock = threading.Lock()

    def route(self, path: str, query: str) -> Reply | None:
        """The health and count routes, or ``None`` for each other path."""
        if path == "/_conformance/health":
            return Reply(200, [("Content-Type", "text/plain;charset=UTF-8")], b"ok")
        if path == "/_conformance/count":
            wanted = parse_qs(query).get("path", [""])[0]
            with self.lock:
                count = self.counts.get(wanted, 0)
            return Reply(200, [("Content-Type", "application/json")], _json({"count": count}))
        return None

    def start(self, path: str) -> int:
        """Count one call of the handler for the path."""
        with self.lock:
            count = self.counts.get(path, 0) + 1
            self.counts[path] = count
        return count

    @staticmethod
    def delay(header: Callable[[str], str | None]) -> float:
        """The wait of ``X-Respond-Delay``, in seconds."""
        return float(header("X-Respond-Delay") or 0) / 1000

    @staticmethod
    def reply(
        count: int, method: str, path: str, header: Callable[[str], str | None], body: bytes
    ) -> Reply:
        """Throw for ``X-Respond-Throw``, else the response of the handler."""
        if header("X-Respond-Throw"):
            raise Thrown("X-Respond-Throw")
        status = int(header("X-Respond-Status") or 201)
        size = int(header("X-Respond-Size") or 0)
        headers = [
            ("Content-Type", "application/json"),
            ("Location", f"{path}/{count}"),
            ("ETag", f'"{count}"'),
            ("X-Saved", str(count)),
            ("X-Request-Id", str(count)),
            ("Set-Cookie", f"session={count}"),
        ]
        value = {
            "count": count,
            "method": method,
            "path": path,
            "bodySha256": hashlib.sha256(body).hexdigest(),
            "bodyBytes": len(body),
            "padding": "x" * size,
        }
        return Reply(status, headers, _json(value))
