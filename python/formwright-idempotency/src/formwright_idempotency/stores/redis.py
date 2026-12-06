"""The Redis store, for redis-py: blocking (``redis.Redis``) and asyncio (``redis.asyncio``).

Each record is one string key, ``<prefix><store key>``, with a JSON value of a fixed shape, so
that the stores of two languages can share one Redis::

    {"v":1,"state":"in-flight","fingerprint":"<hex>","token":"<random>"}
    {"v":1,"state":"completed","fingerprint":"<hex>","token":"<random>",
     "response":{"status":201,"headers":[["location","/orders/41"]],"body":"<base64>"}}

A claim is ``SET key value NX PX lock_timeout``, else ``GET``. Redis removes the key at its
expiry. A Lua script makes ``complete`` and ``release`` check the state and the token.
"""

from __future__ import annotations

import base64
import json
from typing import TYPE_CHECKING, Any

from ..store import Claim, Claimed, Completed, InFlight, SavedResponse
from .memory import ms, new_token

if TYPE_CHECKING:
    import redis
    import redis.asyncio

DEFAULT_PREFIX = "idempotency:"
"""The default prefix of each Redis key."""

_ATTEMPTS = 5

# KEYS[1] is the record. ARGV[1] is the token, ARGV[2] the JSON of the response, ARGV[3] the
# ttl in milliseconds. The script writes the JSON of the record as text, so that an empty list
# of headers stays a JSON array.
_COMPLETE = """
local value = redis.call('GET', KEYS[1])
if not value then return 0 end
local record = cjson.decode(value)
if record.state ~= 'in-flight' or record.token ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1],
  '{"v":1,"state":"completed","fingerprint":' .. cjson.encode(record.fingerprint) ..
  ',"token":' .. cjson.encode(record.token) .. ',"response":' .. ARGV[2] .. '}',
  'PX', ARGV[3])
return 1
"""

# KEYS[1] is the record. ARGV[1] is the token.
_RELEASE = """
local value = redis.call('GET', KEYS[1])
if not value then return 0 end
local record = cjson.decode(value)
if record.state ~= 'in-flight' or record.token ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
return 1
"""


def _in_flight(fingerprint: str, token: str) -> str:
    return json.dumps(
        {"v": 1, "state": "in-flight", "fingerprint": fingerprint, "token": token},
        separators=(",", ":"),
    )


def _response_json(response: SavedResponse) -> str:
    return json.dumps(
        {
            "status": response.status,
            "headers": [[name, value] for name, value in response.headers],
            "body": base64.b64encode(response.body).decode("ascii"),
        },
        separators=(",", ":"),
    )


def _claim_of(value: bytes | str) -> Claim:
    record: dict[str, Any] = json.loads(value)
    fingerprint = str(record["fingerprint"])
    if record.get("state") != "completed":
        return InFlight(fingerprint)
    saved = record["response"]
    headers = tuple((str(name), str(header)) for name, header in saved.get("headers") or [])
    body = base64.b64decode(saved.get("body") or "")
    return Completed(fingerprint, SavedResponse(int(saved["status"]), headers, body))


class RedisStore:
    """A store in Redis, for ``redis.Redis``. Two processes or two hosts can share it.

    :param client: A ``redis.Redis`` client. Give ``client`` or ``url``.
    :param url: A Redis URL, for example ``redis://127.0.0.1:6379/0``.
    :param prefix: The prefix of each key. The default is ``idempotency:``.
    """

    def __init__(
        self,
        client: redis.Redis | None = None,
        *,
        url: str | None = None,
        prefix: str = DEFAULT_PREFIX,
    ) -> None:
        if client is None:
            if url is None:
                raise TypeError("RedisStore needs a client or a url")
            import redis as redis_module

            client = redis_module.Redis.from_url(url)
        self.client = client
        self.prefix = prefix
        self._complete = client.register_script(_COMPLETE)
        self._release = client.register_script(_RELEASE)

    def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """See :meth:`formwright_idempotency.IdempotencyStore.claim`."""
        key = self.prefix + store_key
        for _ in range(_ATTEMPTS):
            token = new_token()
            if self.client.set(key, _in_flight(fingerprint, token), nx=True, px=ms(lock_timeout)):
                return Claimed(token)
            value = self.client.get(key)
            if value is not None:
                return _claim_of(value)
        raise RuntimeError(f"could not claim {key} in {_ATTEMPTS} attempts")

    def complete(self, store_key: str, token: str, response: SavedResponse, ttl: float) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.complete`."""
        self._complete(
            keys=[self.prefix + store_key], args=[token, _response_json(response), ms(ttl)]
        )

    def release(self, store_key: str, token: str) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.release`."""
        self._release(keys=[self.prefix + store_key], args=[token])


class AsyncRedisStore:
    """A store in Redis, for ``redis.asyncio.Redis``. The record format is the format of
    :class:`RedisStore`, so the two can share one Redis.

    :param client: A ``redis.asyncio.Redis`` client. Give ``client`` or ``url``.
    :param url: A Redis URL, for example ``redis://127.0.0.1:6379/0``.
    :param prefix: The prefix of each key. The default is ``idempotency:``.
    """

    def __init__(
        self,
        client: redis.asyncio.Redis | None = None,
        *,
        url: str | None = None,
        prefix: str = DEFAULT_PREFIX,
    ) -> None:
        if client is None:
            if url is None:
                raise TypeError("AsyncRedisStore needs a client or a url")
            import redis.asyncio as redis_asyncio

            client = redis_asyncio.Redis.from_url(url)
        self.client = client
        self.prefix = prefix
        self._complete = client.register_script(_COMPLETE)
        self._release = client.register_script(_RELEASE)

    async def claim(self, store_key: str, fingerprint: str, lock_timeout: float) -> Claim:
        """See :meth:`formwright_idempotency.IdempotencyStore.claim`."""
        key = self.prefix + store_key
        for _ in range(_ATTEMPTS):
            token = new_token()
            value = _in_flight(fingerprint, token)
            if await self.client.set(key, value, nx=True, px=ms(lock_timeout)):
                return Claimed(token)
            existing = await self.client.get(key)
            if existing is not None:
                return _claim_of(existing)
        raise RuntimeError(f"could not claim {key} in {_ATTEMPTS} attempts")

    async def complete(
        self, store_key: str, token: str, response: SavedResponse, ttl: float
    ) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.complete`."""
        await self._complete(
            keys=[self.prefix + store_key], args=[token, _response_json(response), ms(ttl)]
        )

    async def release(self, store_key: str, token: str) -> None:
        """See :meth:`formwright_idempotency.IdempotencyStore.release`."""
        await self._release(keys=[self.prefix + store_key], args=[token])
