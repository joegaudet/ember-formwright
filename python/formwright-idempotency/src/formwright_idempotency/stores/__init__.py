"""The stores. Each one keeps the records of the protocol (FR-8) with an atomic claim.

The Redis and SQL stores load their library on first use, so the package needs only the
libraries of the stores that an app uses.
"""

from __future__ import annotations

import importlib
from typing import TYPE_CHECKING, Any

from .memory import AsyncMemoryStore, MemoryStore

if TYPE_CHECKING:
    from ..django.store import DjangoStore
    from .redis import AsyncRedisStore, RedisStore
    from .sqlalchemy import AsyncSQLAlchemyStore, SQLAlchemyStore

__all__ = [
    "AsyncMemoryStore",
    "AsyncRedisStore",
    "AsyncSQLAlchemyStore",
    "DjangoStore",
    "MemoryStore",
    "RedisStore",
    "SQLAlchemyStore",
]

_LAZY = {
    "RedisStore": ".redis",
    "AsyncRedisStore": ".redis",
    "SQLAlchemyStore": ".sqlalchemy",
    "AsyncSQLAlchemyStore": ".sqlalchemy",
    "DjangoStore": "..django.store",
}


def __getattr__(name: str) -> Any:
    module = _LAZY.get(name)
    if module is None:
        raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
    return getattr(importlib.import_module(module, __name__), name)
