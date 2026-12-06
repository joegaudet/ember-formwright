"""WarpDrive saves on a real JSON:API app, through the ASGI middleware.

millwork-fastapi makes the app: fastapi-jsonapi and its SQLAlchemy data layer. The app and the
store use one database: SQLite (aiosqlite) and, when FW_IDEM_POSTGRES_URL is set, PostgreSQL.
WarpDrive sends each save with an Idempotency-Key. A retry with the same key gets the same bytes,
and the app does not run again. The app answers a bad attribute with a 422 error document. Its
errors have ``source.pointer``, and Formwright shows them with ``record.errors.errorsFor(path)``.
The middleware saves that document and replays it too.

The test needs Python 3.11 or later, as millwork-fastapi does. ``conftest.py`` leaves it out on
Python 3.10.
"""

from __future__ import annotations

# millwork_fastapi first: it must run before fastapi_jsonapi is imported.
from millwork_fastapi import (
    JSONAPI_MEDIA_TYPE,
    ApplicationBuilder,
    BaseModel,
    Operation,
    OperationConfig,
    View,
)

# isort: split

import asyncio
import json
import uuid
from collections.abc import AsyncIterator, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Annotated, Any, ClassVar

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import AfterValidator, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from formwright_idempotency import IdempotencyEvent
from formwright_idempotency.asgi import IdempotencyMiddleware
from formwright_idempotency.problems import PROBLEM_TYPE_BASE

from .support import POSTGRES_URL, sqlalchemy_postgres_url

JSON_API = JSONAPI_MEDIA_TYPE


class Base(DeclarativeBase):
    pass


class Order(Base):
    __tablename__ = "millwork_orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    sku: Mapped[str]
    qty: Mapped[int]


def _not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("must not be blank")
    return value


def _positive(value: int) -> int:
    if value < 1:
        raise ValueError("must be 1 or more")
    return value


class OrderSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    sku: Annotated[str, AfterValidator(_not_blank)]
    qty: Annotated[int, AfterValidator(_positive)]


@dataclass
class Shop:
    """The JSON:API app with the middleware, its database and the events of the middleware."""

    app: FastAPI
    engine: AsyncEngine
    events: list[IdempotencyEvent]

    @property
    def types(self) -> list[str]:
        return [event.type for event in self.events]

    def rows(self) -> list[tuple[str, int]]:
        """The orders in the database: (sku, qty) for each row."""

        async def read() -> list[tuple[str, int]]:
            async with self.engine.connect() as connection:
                result = await connection.execute(select(Order.sku, Order.qty).order_by(Order.id))
                return [(sku, qty) for sku, qty in result.all()]

        return asyncio.run(read())

    def count(self) -> int:
        async def read() -> int:
            async with self.engine.connect() as connection:
                return int(await connection.scalar(select(func.count()).select_from(Order)) or 0)

        return asyncio.run(read())


def _shop_app(engine: AsyncEngine, store: Any, events: list[IdempotencyEvent]) -> FastAPI:
    """The app of the README: an order resource of millwork-fastapi, with the middleware."""
    sessions = async_sessionmaker(engine, expire_on_commit=False)

    async def get_session() -> AsyncIterator[AsyncSession]:
        async with sessions() as session:
            yield session

    class SessionDependency(BaseModel):
        model_config = ConfigDict(arbitrary_types_allowed=True)

        session: AsyncSession = Depends(get_session)

    def data_layer_kwargs(view: View, dto: SessionDependency) -> dict[str, Any]:
        return {"session": dto.session}

    class ShopView(View):
        operation_dependencies: ClassVar[dict[Operation, OperationConfig]] = {
            Operation.ALL: OperationConfig(
                dependencies=SessionDependency,
                prepare_data_layer_kwargs=data_layer_kwargs,
            ),
        }

    app = FastAPI()
    builder = ApplicationBuilder(app)
    builder.add_resource(
        path="/orders",
        tags=["orders"],
        resource_type="order",
        view=ShopView,
        model=Order,
        schema=OrderSchema,
    )
    builder.initialize()
    app.add_middleware(IdempotencyMiddleware, store=store, on_event=events.append)
    return app


def _shop(url: str, **connect: Any) -> Iterator[Shop]:
    """A shop on the database of ``url``. The tables are dropped at the end.

    ``NullPool`` keeps no connection, so the event loop of the test client can use the engine.
    """
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import NullPool

    from formwright_idempotency.stores import AsyncSQLAlchemyStore
    from formwright_idempotency.stores.sqlalchemy import idempotency_records_table

    engine = create_async_engine(url, poolclass=NullPool, connect_args=connect)
    table = idempotency_records_table(name=f"millwork_{uuid.uuid4().hex[:12]}")
    store = AsyncSQLAlchemyStore(engine, table=table)

    async def create() -> None:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        await store.create_table()

    async def drop() -> None:
        async with engine.begin() as connection:
            await connection.run_sync(lambda sync: table.drop(sync, checkfirst=True))
            await connection.run_sync(Base.metadata.drop_all)
        await engine.dispose()

    asyncio.run(create())
    events: list[IdempotencyEvent] = []
    try:
        yield Shop(_shop_app(engine, store, events), engine, events)
    finally:
        asyncio.run(drop())


DATABASES = ["sqlite", *(["postgres"] if POSTGRES_URL else [])]
"""The databases. PostgreSQL runs when FW_IDEM_POSTGRES_URL is set, as in CI."""


@pytest.fixture(params=DATABASES)
def shop(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[Shop]:
    if request.param == "sqlite":
        yield from _shop(f"sqlite+aiosqlite:///{tmp_path / 'shop.sqlite3'}")
    else:
        schema = request.getfixturevalue("postgres_schema")
        url = sqlalchemy_postgres_url(str(POSTGRES_URL))
        yield from _shop(url, options=f"-csearch_path={schema}")


def _headers(key: str | None = None) -> dict[str, str]:
    """The headers of a WarpDrive save. The key is a Structured Field string."""
    headers = {"Content-Type": JSON_API, "Accept": JSON_API}
    if key is not None:
        headers["Idempotency-Key"] = f'"{key}"'
    return headers


def _key() -> str:
    return str(uuid.uuid4())


def _create(sku: str, qty: int) -> bytes:
    """The body of a WarpDrive create: no id, the attributes of the new record."""
    document = {"data": {"type": "order", "attributes": {"sku": sku, "qty": qty}}}
    return json.dumps(document).encode()


def _patch(order_id: str, **attributes: Any) -> bytes:
    """The body of a partial PATCH: only the changed attributes."""
    document = {"data": {"type": "order", "id": order_id, "attributes": attributes}}
    return json.dumps(document).encode()


def test_a_retried_create_gets_the_same_bytes_and_makes_one_row(shop: Shop) -> None:
    key = _key()
    body = _create("TBL-OAK-180", 1)
    with TestClient(shop.app) as client:
        first = client.post("/orders", content=body, headers=_headers(key))
        retry = client.post("/orders", content=body, headers=_headers(key))
        listed = client.get("/orders", headers=_headers())
    assert first.status_code == 201
    assert first.headers["content-type"] == JSON_API
    created = first.json()["data"]
    assert created["type"] == "order"
    assert isinstance(created["id"], str)
    assert created["attributes"] == {"sku": "TBL-OAK-180", "qty": 1}
    assert "idempotent-replayed" not in first.headers
    assert retry.status_code == 201
    assert retry.content == first.content
    assert retry.headers["content-type"] == JSON_API
    assert retry.headers["idempotent-replayed"] == "true"
    assert shop.rows() == [("TBL-OAK-180", 1)]
    assert listed.json()["meta"]["total"] == 1
    assert shop.types == ["claimed", "saved", "replayed"]


def test_a_retried_partial_patch_gets_the_same_bytes_and_does_not_run_again(shop: Shop) -> None:
    with TestClient(shop.app) as client:
        created = client.post("/orders", content=_create("TBL-OAK-180", 1), headers=_headers())
        order_id = created.json()["data"]["id"]
        key = _key()
        body = _patch(order_id, qty=2)
        first = client.patch(f"/orders/{order_id}", content=body, headers=_headers(key))
        # Another save changes the row. The retry of the first PATCH must not undo it.
        other = _patch(order_id, qty=3)
        client.patch(f"/orders/{order_id}", content=other, headers=_headers(_key()))
        retry = client.patch(f"/orders/{order_id}", content=body, headers=_headers(key))
    assert first.status_code == 200
    assert first.headers["content-type"] == JSON_API
    assert first.json()["data"]["attributes"] == {"sku": "TBL-OAK-180", "qty": 2}
    assert retry.status_code == 200
    assert retry.content == first.content
    assert retry.headers["content-type"] == JSON_API
    assert retry.headers["idempotent-replayed"] == "true"
    assert shop.rows() == [("TBL-OAK-180", 3)]
    assert shop.types == ["claimed", "saved", "claimed", "saved", "replayed"]


def test_a_422_error_document_is_saved_and_a_fixed_body_needs_a_new_key(shop: Shop) -> None:
    key = _key()
    blank = _create("  ", 1)
    fixed = _create("TBL-OAK-180", 1)
    with TestClient(shop.app) as client:
        first = client.post("/orders", content=blank, headers=_headers(key))
        retry = client.post("/orders", content=blank, headers=_headers(key))
        reused = client.post("/orders", content=fixed, headers=_headers(key))
        assert shop.count() == 0
        saved = client.post("/orders", content=fixed, headers=_headers(_key()))
    assert first.status_code == 422
    assert first.headers["content-type"] == JSON_API
    [error] = first.json()["errors"]
    assert error["status"] == "422"
    assert error["source"] == {"pointer": "/data/attributes/sku"}
    assert "must not be blank" in error["detail"]
    assert retry.status_code == 422
    assert retry.content == first.content
    assert retry.headers["content-type"] == JSON_API
    assert retry.headers["idempotent-replayed"] == "true"
    assert reused.status_code == 422
    assert reused.headers["content-type"] == "application/problem+json"
    assert reused.json()["type"] == f"{PROBLEM_TYPE_BASE}#key-reused"
    assert saved.status_code == 201
    assert shop.rows() == [("TBL-OAK-180", 1)]
    assert shop.types == ["claimed", "saved", "replayed", "key-reused", "claimed", "saved"]


def test_the_same_key_with_another_body_gets_the_key_reused_problem(shop: Shop) -> None:
    key = _key()
    with TestClient(shop.app) as client:
        first = client.post("/orders", content=_create("TBL-OAK-180", 1), headers=_headers(key))
        reused = client.post("/orders", content=_create("TBL-OAK-180", 2), headers=_headers(key))
    assert first.status_code == 201
    assert reused.status_code == 422
    assert reused.headers["content-type"] == "application/problem+json"
    assert "idempotent-replayed" not in reused.headers
    assert reused.json()["type"] == f"{PROBLEM_TYPE_BASE}#key-reused"
    assert shop.rows() == [("TBL-OAK-180", 1)]
    assert shop.types == ["claimed", "saved", "key-reused"]
