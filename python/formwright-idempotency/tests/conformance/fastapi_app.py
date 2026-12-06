"""The conformance app on FastAPI, served by uvicorn.

    FW_IDEM_PROFILE=default uv run --frozen python -m tests.conformance.fastapi_app 4322

With ``FW_IDEM_STORE=redis``, the store is :class:`AsyncRedisStore` on ``FW_IDEM_REDIS_URL``,
with a key prefix of its own. The app deletes its keys when it stops.
"""

from __future__ import annotations

import asyncio
import os
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI, Request, Response
from starlette.types import Scope

from formwright_idempotency.asgi import IdempotencyMiddleware, request_target
from formwright_idempotency.stores import AsyncMemoryStore, AsyncRedisStore

from .common import METHODS, Handler, Reply, no_event, port, profile


def x_user(scope: Scope) -> str | None:
    """The scope hook: the ``X-User`` header is the user."""
    return Request(scope).headers.get("x-user")


async def _nothing() -> None:
    return None


def make_store() -> tuple[AsyncMemoryStore | AsyncRedisStore, Callable[[], Awaitable[None]]]:
    """The store of ``FW_IDEM_STORE``, and a function that removes its records."""
    if os.environ.get("FW_IDEM_STORE") != "redis":
        return AsyncMemoryStore(), _nothing
    from redis.asyncio import Redis

    prefix = f"fw-idem-python-conformance:{uuid.uuid4().hex}:"
    client = Redis.from_url(os.environ["FW_IDEM_REDIS_URL"])

    async def remove() -> None:
        keys = [key async for key in client.scan_iter(match=f"{prefix}*", count=1000)]
        if keys:
            await client.delete(*keys)
        await client.aclose()

    return AsyncRedisStore(client, prefix=prefix), remove


def to_response(reply: Reply) -> Response:
    return Response(reply.body, status_code=reply.status, headers=dict(reply.headers))


def create_app() -> FastAPI:
    handler = Handler()
    store, remove = make_store()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        yield
        await remove()

    app = FastAPI(lifespan=lifespan)
    app.add_middleware(
        IdempotencyMiddleware, store=store, scope=x_user, on_event=no_event, **profile()
    )

    @app.api_route("/{rest:path}", methods=METHODS)
    async def conformance(request: Request) -> Response:
        path, _ = request_target(request.scope)
        routed = handler.route(path, request.url.query)
        if routed is not None:
            return to_response(routed)
        count = handler.start(path)
        body = await request.body()
        delay = handler.delay(request.headers.get)
        if delay:
            await asyncio.sleep(delay)
        return to_response(handler.reply(count, request.method, path, request.headers.get, body))

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="127.0.0.1", port=port(4322), log_level="warning")
