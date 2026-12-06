"""The SQL store on SQLAlchemy Core, blocking (``Engine``) and asyncio (``AsyncEngine``).

The table is ``idempotency_records``. The Alembic script in
``formwright_idempotency/migrations/alembic_idempotency_records.py`` makes it, and so does
:meth:`SQLAlchemyStore.create_table`. ``expires_at`` is in epoch milliseconds: the lock expiry
while the record is in flight, and the record expiry when it is completed.

On PostgreSQL and SQLite a claim is one ``INSERT ... ON CONFLICT DO UPDATE ... WHERE
expires_at < now RETURNING token``. On another database it is an ``INSERT``, and after a
duplicate key an ``UPDATE ... WHERE expires_at < now``. Each is atomic.
"""

from __future__ import annotations

import json
import time
from collections.abc import Callable, Mapping
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    CHAR,
    BigInteger,
    Column,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    String,
    Table,
    Text,
    delete,
    insert,
    select,
    update,
)
from sqlalchemy.exc import IntegrityError

from ..store import Claim, Claimed, Completed, InFlight, SavedResponse
from .memory import ms, new_token

if TYPE_CHECKING:
    from sqlalchemy.engine import Engine, Row
    from sqlalchemy.ext.asyncio import AsyncEngine
    from sqlalchemy.sql.dml import Delete, Insert, Update
    from sqlalchemy.sql.selectable import Select

TABLE_NAME = "idempotency_records"
"""The name of the table."""

_ATTEMPTS = 5


def idempotency_records_table(metadata: MetaData | None = None, name: str = TABLE_NAME) -> Table:
    """Return the table of the records in ``metadata`` (a new ``MetaData`` by default).

    Add it to the metadata of an app, so that Alembic autogenerate knows it.
    """
    return Table(
        name,
        metadata if metadata is not None else MetaData(),
        Column("store_key", CHAR(64), primary_key=True),
        Column("fingerprint", CHAR(64), nullable=False),
        Column("state", String(16), nullable=False),
        Column("token", String(64), nullable=False),
        Column("status", Integer, nullable=True),
        Column("headers", Text, nullable=False),
        Column("body", LargeBinary, nullable=True),
        Column("expires_at", BigInteger, nullable=False),
        Index(f"{name}_expires_at", "expires_at"),
    )


def _claim_of(row: Row[Any]) -> Claim:
    if row.state != "completed":
        return InFlight(row.fingerprint)
    headers = tuple((str(name), str(value)) for name, value in json.loads(row.headers or "[]"))
    body = bytes(row.body) if row.body is not None else b""
    return Completed(row.fingerprint, SavedResponse(int(row.status), headers, body))


class _Statements:
    """The statements of the store, for the sync and the async store."""

    def __init__(self, table: Table, dialect: str, on_conflict: bool | None) -> None:
        self.table = table
        self.dialect = dialect
        if on_conflict is None:
            on_conflict = dialect in ("postgresql", "sqlite")
        elif on_conflict and dialect not in ("postgresql", "sqlite"):
            raise ValueError(f"on_conflict needs PostgreSQL or SQLite, not {dialect}")
        self.on_conflict = on_conflict

    def _in_flight(
        self, store_key: str, fingerprint: str, token: str, expires: int
    ) -> Mapping[str, Any]:
        return {
            "store_key": store_key,
            "fingerprint": fingerprint,
            "state": "in-flight",
            "token": token,
            "status": None,
            "headers": "[]",
            "body": None,
            "expires_at": expires,
        }

    def upsert(
        self, store_key: str, fingerprint: str, token: str, expires: int, now: int
    ) -> Insert:
        """INSERT ... ON CONFLICT DO UPDATE ... WHERE expires_at < now RETURNING token."""
        values = self._in_flight(store_key, fingerprint, token, expires)
        names = [name for name in values if name != "store_key"]
        keys = [self.table.c.store_key]
        expired = self.table.c.expires_at < now
        statement: Insert
        if self.dialect == "postgresql":
            from sqlalchemy.dialects import postgresql

            pg = postgresql.insert(self.table).values(values)
            changed = {name: pg.excluded[name] for name in names}
            statement = pg.on_conflict_do_update(index_elements=keys, set_=changed, where=expired)
        else:
            from sqlalchemy.dialects import sqlite

            lite = sqlite.insert(self.table).values(values)
            changed = {name: lite.excluded[name] for name in names}
            statement = lite.on_conflict_do_update(index_elements=keys, set_=changed, where=expired)
        return statement.returning(self.table.c.token)

    def insert(self, store_key: str, fingerprint: str, token: str, expires: int) -> Insert:
        """A plain INSERT of an in-flight record."""
        return insert(self.table).values(self._in_flight(store_key, fingerprint, token, expires))

    def take_over(
        self, store_key: str, fingerprint: str, token: str, expires: int, now: int
    ) -> Update:
        """An UPDATE that replaces an expired record."""
        values = dict(self._in_flight(store_key, fingerprint, token, expires))
        del values["store_key"]
        return (
            update(self.table)
            .where(self.table.c.store_key == store_key, self.table.c.expires_at < now)
            .values(values)
        )

    def read(self, store_key: str) -> Select[Any]:
        """The SELECT of one record."""
        c = self.table.c
        return select(c.fingerprint, c.state, c.status, c.headers, c.body).where(
            c.store_key == store_key
        )

    def complete(self, store_key: str, token: str, response: SavedResponse, expires: int) -> Update:
        """The UPDATE that saves the response of the holder of the token."""
        c = self.table.c
        return (
            update(self.table)
            .where(c.store_key == store_key, c.token == token, c.state == "in-flight")
            .values(
                state="completed",
                status=response.status,
                headers=json.dumps([[name, value] for name, value in response.headers]),
                body=response.body,
                expires_at=expires,
            )
        )

    def release(self, store_key: str, token: str) -> Delete:
        """The DELETE of the in-flight record of the holder of the token."""
        c = self.table.c
        return delete(self.table).where(
            c.store_key == store_key, c.token == token, c.state == "in-flight"
        )

    def purge(self, now: int) -> Delete:
        """The DELETE of each expired record."""
        return delete(self.table).where(self.table.c.expires_at < now)


class SQLAlchemyStore:
    """A store in a SQL database, on a SQLAlchemy ``Engine``.

    :param engine: The engine, for example ``create_engine("postgresql+psycopg://…")``.
    :param table: The table. The default is :func:`idempotency_records_table`.
    :param now: The clock, in seconds since the epoch. The default is :func:`time.time`.
    :param on_conflict: Claim with ``INSERT ... ON CONFLICT``. The default is ``True`` on
        PostgreSQL and SQLite, and ``False`` (the portable form) on other databases.
    """

    def __init__(
        self,
        engine: Engine,
        *,
        table: Table | None = None,
        now: Callable[[], float] = time.time,
        on_conflict: bool | None = None,
    ) -> None:
        self.engine = engine
        self.table = table if table is not None else idempotency_records_table()
        self._now = now
        self._sql = _Statements(self.table, engine.dialect.name, on_conflict)

    def create_table(self) -> None:
        """Make the table when it does not exist. Apps use a migration instead."""
        self.table.create(self.engine, checkfirst=True)

    def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """See :meth:`formwright_idempotency.IdempotencyStore.claim`."""
        for _ in range(_ATTEMPTS):
            now = ms(self._now())
            token = new_token()
            expires = now + ms(lock_timeout)
            if self._sql.on_conflict:
                with self.engine.begin() as connection:
                    statement = self._sql.upsert(store_key, fingerprint, token, expires, now)
                    if connection.execute(statement).first() is not None:
                        return Claimed(token)
                    row = connection.execute(self._sql.read(store_key)).first()
            else:
                try:
                    with self.engine.begin() as connection:
                        connection.execute(self._sql.insert(store_key, fingerprint, token, expires))
                    return Claimed(token)
                except IntegrityError:
                    pass
                with self.engine.begin() as connection:
                    update = self._sql.take_over(store_key, fingerprint, token, expires, now)
                    if connection.execute(update).rowcount == 1:
                        return Claimed(token)
                    row = connection.execute(self._sql.read(store_key)).first()
            if row is not None:
                return _claim_of(row)
        raise RuntimeError(f"could not claim {store_key} in {_ATTEMPTS} attempts")

    def complete(self, store_key: str, token: str, response: SavedResponse, ttl: float) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.complete`."""
        expires = ms(self._now()) + ms(ttl)
        with self.engine.begin() as connection:
            connection.execute(self._sql.complete(store_key, token, response, expires))

    def release(self, store_key: str, token: str) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.release`."""
        with self.engine.begin() as connection:
            connection.execute(self._sql.release(store_key, token))

    def purge(self) -> int:
        """Delete each expired record. Run it from time to time, for example each hour.

        :returns: The number of deleted records.
        """
        with self.engine.begin() as connection:
            return int(connection.execute(self._sql.purge(ms(self._now()))).rowcount)


class AsyncSQLAlchemyStore:
    """A store in a SQL database, on a SQLAlchemy ``AsyncEngine``.

    The options and the table are the options and the table of :class:`SQLAlchemyStore`.

    :param engine: The engine, for example ``create_async_engine("postgresql+psycopg://…")``.
    """

    def __init__(
        self,
        engine: AsyncEngine,
        *,
        table: Table | None = None,
        now: Callable[[], float] = time.time,
        on_conflict: bool | None = None,
    ) -> None:
        self.engine = engine
        self.table = table if table is not None else idempotency_records_table()
        self._now = now
        self._sql = _Statements(self.table, engine.dialect.name, on_conflict)

    async def create_table(self) -> None:
        """Make the table when it does not exist. Apps use a migration instead."""
        async with self.engine.begin() as connection:
            await connection.run_sync(lambda sync: self.table.create(sync, checkfirst=True))

    async def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """See :meth:`formwright_idempotency.IdempotencyStore.claim`."""
        for _ in range(_ATTEMPTS):
            now = ms(self._now())
            token = new_token()
            expires = now + ms(lock_timeout)
            if self._sql.on_conflict:
                async with self.engine.begin() as connection:
                    statement = self._sql.upsert(store_key, fingerprint, token, expires, now)
                    if (await connection.execute(statement)).first() is not None:
                        return Claimed(token)
                    row = (await connection.execute(self._sql.read(store_key))).first()
            else:
                try:
                    async with self.engine.begin() as connection:
                        await connection.execute(
                            self._sql.insert(store_key, fingerprint, token, expires)
                        )
                    return Claimed(token)
                except IntegrityError:
                    pass
                async with self.engine.begin() as connection:
                    update = self._sql.take_over(store_key, fingerprint, token, expires, now)
                    if (await connection.execute(update)).rowcount == 1:
                        return Claimed(token)
                    row = (await connection.execute(self._sql.read(store_key))).first()
            if row is not None:
                return _claim_of(row)
        raise RuntimeError(f"could not claim {store_key} in {_ATTEMPTS} attempts")

    async def complete(
        self, store_key: str, token: str, response: SavedResponse, ttl: float
    ) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.complete`."""
        expires = ms(self._now()) + ms(ttl)
        async with self.engine.begin() as connection:
            await connection.execute(self._sql.complete(store_key, token, response, expires))

    async def release(self, store_key: str, token: str) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.release`."""
        async with self.engine.begin() as connection:
            await connection.execute(self._sql.release(store_key, token))

    async def purge(self) -> int:
        """Delete each expired record. See :meth:`SQLAlchemyStore.purge`."""
        async with self.engine.begin() as connection:
            result = await connection.execute(self._sql.purge(ms(self._now())))
            return int(result.rowcount)
