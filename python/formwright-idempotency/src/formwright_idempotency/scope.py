"""The scope and the store key (protocol FR-2, vectors: store-key.json)."""

from __future__ import annotations

import hashlib


def sha256_hex(data: str | bytes) -> str:
    """Return the hex SHA-256 of a string (as UTF-8) or of bytes: 64 lower-case hex characters."""
    return hashlib.sha256(data.encode("utf-8") if isinstance(data, str) else data).hexdigest()


def default_scope(user: str | None = None, authorization: str | None = None) -> str:
    """Return the default scope of a request.

    The scope is ``user:<id>`` for a signed-in user, else ``authorization:<SHA-256 of the
    Authorization header>``, else ``anonymous``. An empty value counts as no value.

    :param user: The id of the user that the framework knows, if any.
    :param authorization: The value of the Authorization header, if any.
    """
    if user:
        return f"user:{user}"
    if authorization:
        return f"authorization:{sha256_hex(authorization)}"
    return "anonymous"


def store_key(scope: str, method: str, path: str, key: str) -> str:
    """Return the key of a record in the store.

    It is the hex SHA-256 of the scope, the method in upper case, the path and the key, with a
    line feed between each part. A store dump shows no client key.

    :param scope: The scope of the request (:func:`default_scope`).
    :param method: The request method.
    :param path: The request path as received, with no query string.
    :param key: The parsed idempotency key.
    """
    return sha256_hex("\n".join((scope, method.upper(), path, key)))
