"""WarpDrive saves on FastAPI, through the ASGI middleware, on each async store.

WarpDrive creates a record with a POST and updates it with a PATCH. Each request has an
``application/vnd.api+json`` body and an Idempotency-Key. A retry must get the same bytes and
the same Content-Type, also for a 422 error document. WarpDrive reads that document into
``record.errors``. The bodies here are fixed strings: the middleware only saves bytes.
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI, Request, Response
from fastapi.testclient import TestClient

from formwright_idempotency import IdempotencyEvent
from formwright_idempotency.asgi import IdempotencyMiddleware
from formwright_idempotency.stores import AsyncMemoryStore

from .support import POSTGRES_URL, sqlalchemy_postgres_url

JSON_API = "application/vnd.api+json"
KEY = "1f0a5c8e-3d2b-4e6f-9a7c-5b8d2e4f6a1c"

CREATE = b'{"data":{"type":"orders","attributes":{"sku":"TBL-OAK-180","qty":1}}}'
CREATED = b'{"data":{"type":"orders","id":"41","attributes":{"sku":"TBL-OAK-180","qty":1}}}'
UPDATE = b'{"data":{"type":"orders","id":"41","attributes":{"qty":2}}}'
UPDATED = b'{"data":{"type":"orders","id":"41","attributes":{"sku":"TBL-OAK-180","qty":2}}}'
SOLD_OUT = b'{"data":{"type":"orders","attributes":{"sku":"TBL-SOLD-OUT","qty":1}}}'
REFUSED = (
    b'{"errors":[{"status":"422","title":"Invalid Attribute","detail":"is sold out",'
    b'"source":{"pointer":"/data/attributes/sku"}},{"status":"422","title":"Invalid Order",'
    b'"detail":"The shop is closed.","source":{"pointer":"/data"}}]}'
)


class Orders:
    """A FastAPI app with the middleware. Its routes answer with fixed JSON:API documents."""

    def __init__(self, store: Any) -> None:
        self.bodies: list[bytes] = []
        self.events: list[IdempotencyEvent] = []
        app = FastAPI()

        @app.post("/orders")
        async def create(request: Request) -> Response:
            body = await request.body()
            self.bodies.append(body)
            if body == SOLD_OUT:
                return Response(REFUSED, status_code=422, media_type=JSON_API)
            headers = {"Location": "/orders/41"}
            return Response(CREATED, status_code=201, media_type=JSON_API, headers=headers)

        @app.patch("/orders/{order_id}")
        async def update(order_id: str, request: Request) -> Response:
            self.bodies.append(await request.body())
            return Response(UPDATED, media_type=JSON_API)

        app.add_middleware(IdempotencyMiddleware, store=store, on_event=self.events.append)
        self.app = app

    @property
    def types(self) -> list[str]:
        return [event.type for event in self.events]


def _headers() -> dict[str, str]:
    """The headers of a WarpDrive request builder: the key is a Structured Field string."""
    return {"Content-Type": JSON_API, "Accept": JSON_API, "Idempotency-Key": f'"{KEY}"'}


def _sql_store(url: str, **connect: Any) -> Iterator[Any]:
    """An AsyncSQLAlchemyStore with a table of its own, dropped at the end.

    ``NullPool`` keeps no connection, so the event loop of the test client can use the engine.
    """
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool

    from formwright_idempotency.stores import AsyncSQLAlchemyStore
    from formwright_idempotency.stores.sqlalchemy import idempotency_records_table

    engine = create_async_engine(url, poolclass=NullPool, connect_args=connect)
    table = idempotency_records_table(name=f"json_api_{uuid.uuid4().hex[:12]}")
    store = AsyncSQLAlchemyStore(engine, table=table)

    async def drop() -> None:
        async with engine.begin() as connection:
            await connection.run_sync(lambda sync: table.drop(sync, checkfirst=True))
        await engine.dispose()

    asyncio.run(store.create_table())
    try:
        yield store
    finally:
        asyncio.run(drop())


STORES = ["memory", "sqlite", *(["postgres"] if POSTGRES_URL else [])]
"""The async stores. PostgreSQL runs when FW_IDEM_POSTGRES_URL is set, as in CI."""


@pytest.fixture(params=STORES)
def store(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[Any]:
    if request.param == "memory":
        yield AsyncMemoryStore()
    elif request.param == "sqlite":
        yield from _sql_store(f"sqlite+aiosqlite:///{tmp_path / 'store.sqlite3'}")
    else:
        schema = request.getfixturevalue("postgres_schema")
        url = sqlalchemy_postgres_url(str(POSTGRES_URL))
        yield from _sql_store(url, options=f"-csearch_path={schema}")


def test_a_retried_json_api_create_gets_the_same_bytes(store: Any) -> None:
    orders = Orders(store)
    with TestClient(orders.app) as client:
        first = client.post("/orders", content=CREATE, headers=_headers())
        retry = client.post("/orders", content=CREATE, headers=_headers())
    assert first.status_code == 201
    assert first.content == CREATED
    assert first.headers["content-type"] == JSON_API
    assert "idempotent-replayed" not in first.headers
    assert retry.status_code == 201
    assert retry.content == first.content
    assert retry.headers["content-type"] == first.headers["content-type"]
    assert retry.headers["location"] == "/orders/41"
    assert retry.headers["idempotent-replayed"] == "true"
    assert orders.bodies == [CREATE]
    assert orders.types == ["claimed", "saved", "replayed"]


def test_a_retried_json_api_update_gets_the_same_bytes(store: Any) -> None:
    orders = Orders(store)
    with TestClient(orders.app) as client:
        first = client.patch("/orders/41", content=UPDATE, headers=_headers())
        retry = client.patch("/orders/41", content=UPDATE, headers=_headers())
    assert first.status_code == 200
    assert first.content == UPDATED
    assert first.headers["content-type"] == JSON_API
    assert retry.status_code == 200
    assert retry.content == first.content
    assert retry.headers["content-type"] == first.headers["content-type"]
    assert retry.headers["idempotent-replayed"] == "true"
    assert orders.bodies == [UPDATE]


def test_a_saved_json_api_error_document_replays_the_same_bytes(store: Any) -> None:
    orders = Orders(store)
    with TestClient(orders.app) as client:
        first = client.post("/orders", content=SOLD_OUT, headers=_headers())
        retry = client.post("/orders", content=SOLD_OUT, headers=_headers())
    assert first.status_code == 422
    assert first.content == REFUSED
    assert first.headers["content-type"] == JSON_API
    assert retry.status_code == 422
    assert retry.content == first.content
    assert retry.headers["content-type"] == JSON_API
    assert retry.headers["idempotent-replayed"] == "true"
    assert orders.bodies == [SOLD_OUT]
    assert orders.types == ["claimed", "saved", "replayed"]


def test_another_json_api_body_with_the_same_key_gets_the_key_reused_problem(store: Any) -> None:
    orders = Orders(store)
    with TestClient(orders.app) as client:
        client.post("/orders", content=SOLD_OUT, headers=_headers())
        reused = client.post("/orders", content=CREATE, headers=_headers())
    assert reused.status_code == 422
    assert reused.headers["content-type"] == "application/problem+json"
    assert "idempotent-replayed" not in reused.headers
    assert orders.bodies == [SOLD_OUT]
