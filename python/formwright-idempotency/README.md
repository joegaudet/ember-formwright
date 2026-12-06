# formwright-idempotency

The server part of idempotent submits, for Django, FastAPI, Starlette and Flask. A POST or a
PATCH with an `Idempotency-Key` header runs one time. A retry with the same key and the same
body gets the first response again, with the header `Idempotent-Replayed: true`. The package
follows the Formwright Idempotency Protocol, version 1. The protocol follows the IETF draft
[draft-ietf-httpapi-idempotency-key-header-09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-09).

The package needs Python 3.10 or later. It has no dependency of its own. Install the extra of
your framework and of your store:

```bash
pip install "formwright-idempotency[django]"
pip install "formwright-idempotency[redis]"
pip install "formwright-idempotency[sqlalchemy]"
```

| Request                                     | Answer                                                    |
| ------------------------------------------- | --------------------------------------------------------- |
| A new key                                   | The handler runs. The middleware saves its response.      |
| The same key and body, after the first one  | The saved response, with `Idempotent-Replayed: true`.     |
| The same key and body, during the first one | 409 `in-progress`, with `Retry-After: 1`.                 |
| The same key and another body               | 422 `key-reused`.                                         |
| No key, on a route in `required`            | 400 `missing-key`.                                        |
| A key out of the format                     | 400 `invalid-key`.                                        |
| A 5xx, 408, 425 or 429 of the handler       | The middleware deletes the record, so a retry runs again. |
| An exception of the handler                 | The middleware deletes the record, so a retry runs again. |

Each error is an RFC 9457 problem (`application/problem+json`). A key is 16 to 255 characters
from `A-Z`, `a-z`, `0-9`, `.`, `_`, `:` and `-`. The middleware joins the key with the scope,
the method and the path. Thus two users with one key get two records.

## FastAPI and Starlette

Add the ASGI middleware. Use an async store: `AsyncMemoryStore` for one process,
`AsyncRedisStore` or `AsyncSQLAlchemyStore` for more processes.

```python
from fastapi import FastAPI, Request
from starlette.types import Scope

from formwright_idempotency.asgi import IdempotencyMiddleware
from formwright_idempotency.stores import AsyncMemoryStore


def x_user(scope: Scope) -> str | None:
    return Request(scope).headers.get("x-user")


app = FastAPI()
app.add_middleware(
    IdempotencyMiddleware, store=AsyncMemoryStore(), scope=x_user, required=["/payments"]
)
```

The `scope` hook gets the ASGI scope. It returns the id of the user, as a value or as a
coroutine. This example reads a header. A real app reads its session or its token.

Django and Flask mark a view with `@idempotent`. In FastAPI, give `required` a function of the
path and the method. Use it for a route with a path parameter:

```python
app.add_middleware(
    IdempotencyMiddleware,
    store=AsyncMemoryStore(),
    required=lambda path, method: path.startswith("/orders/"),
)
```

An exception of a route deletes the record, also with `save_server_errors`. FastAPI turns an
`HTTPException` into a response first, so the middleware saves a 4xx `HTTPException` as a
response.

### JSON:API for WarpDrive

[millwork-fastapi](https://github.com/joegaudet/millwork/tree/main/python/millwork-fastapi) gives
a FastAPI app the JSON:API routes that WarpDrive reads and writes. It is a thin layer on
fastapi-jsonapi and its SQLAlchemy data layer. A bad attribute gets a 422 JSON:API error
document. Each error has `source.pointer`:

```json
{
  "errors": [
    {
      "status": "422",
      "code": "value_error",
      "title": "Invalid attribute",
      "detail": "Value error, must not be blank",
      "source": { "pointer": "/data/attributes/sku" }
    }
  ],
  "jsonapi": { "version": "1.0" }
}
```

WarpDrive puts these errors on the record. Formwright shows each error on its field, with
`record.errors.errorsFor(path)`. Add the resources with the `ApplicationBuilder` of
millwork-fastapi. Then add the middleware:

```python
from millwork_fastapi import ApplicationBuilder  # first: before fastapi_jsonapi

# isort: split

from fastapi import FastAPI

from formwright_idempotency.asgi import IdempotencyMiddleware
from formwright_idempotency.stores import AsyncSQLAlchemyStore

app = FastAPI()
builder = ApplicationBuilder(app)
builder.add_resource(
    path="/orders",
    tags=["orders"],
    resource_type="order",
    view=AppView,  # a View with a session, as in the README of millwork-fastapi
    model=Order,  # the SQLAlchemy model
    schema=OrderSchema,  # the Pydantic schema
)
builder.initialize()
app.add_middleware(IdempotencyMiddleware, store=AsyncSQLAlchemyStore(engine))
```

- Put each rule of an attribute in a Pydantic validator, such as `AfterValidator`.
  fastapi-jsonapi does not keep the `Field` constraints.
- The middleware saves the 422 as it saves each other response. A retry with the same key gets
  the same document.
- The user then changes the field, and the form drops its key. So the fixed body goes with a new
  key. The old key with the fixed body gets 422 `key-reused`.
- millwork-fastapi needs Python 3.11 or later. It is not on PyPI yet. Install it from Git, as its
  README shows.

`tests/test_asgi_millwork.py` runs this setup on SQLite and PostgreSQL.

## Flask

Add the extension. Use a blocking store: `MemoryStore` for one process with threads,
`RedisStore` or `SQLAlchemyStore` for more processes.

```python
from flask import Flask

from formwright_idempotency.flask import Idempotency, idempotent
from formwright_idempotency.stores import MemoryStore

app = Flask(__name__)
Idempotency(app, store=MemoryStore(), scope=lambda environ: environ.get("HTTP_X_USER"))


@app.post("/payments")
@idempotent
def pay(): ...
```

The `scope` hook gets the WSGI environ. A view with `@idempotent` refuses a request with no key.
An exception of a view deletes the record, also with `save_server_errors`. For another WSGI
app, wrap it with `formwright_idempotency.wsgi.IdempotencyMiddleware`.

## Django

Add the middleware after `AuthenticationMiddleware`, and set `FORMWRIGHT_IDEMPOTENCY`:

```python
MIDDLEWARE = [
    # ...
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "formwright_idempotency.django.IdempotencyMiddleware",
    # ...
]

FORMWRIGHT_IDEMPOTENCY = {
    "STORE": "formwright_idempotency.stores.RedisStore",
    "STORE_OPTIONS": {"url": "redis://127.0.0.1:6379/0"},
    "REQUIRED": ["/payments"],
}
```

- `STORE` is a store, a store class or a dotted path. `STORE_OPTIONS` are the arguments of the
  class.
- The other keys are the options below, in upper case. `SCOPE` and `ON_EVENT` take a function
  or a dotted path.
- The default scope is the primary key of `request.user`, when the user is signed in.
- `@idempotent` from `formwright_idempotency.django` marks a view function or a view class. A
  request to that view with no key gets 400 `missing-key`.
- An exception of a view deletes the record, also with `SAVE_SERVER_ERRORS`.

The middleware reads `request.body`. Django refuses a body over `DATA_UPLOAD_MAX_MEMORY_SIZE`
(2.5 MiB by default). Thus the middleware uses the smaller of `MAX_BODY_BYTES` and that setting.
A bigger body passes with no protection, and the middleware reports `too-large`. To protect a
bigger upload, set `DATA_UPLOAD_MAX_MEMORY_SIZE` to a bigger value. The middleware then keeps
the whole body in memory during the request.

The middleware is synchronous. Under ASGI, Django runs it in a thread. Django adds the
`Content-Type` header to each response, so a 204 replay also has it.

## Options

| Option               | Django key           | Default                                        | Meaning                                                 |
| -------------------- | -------------------- | ---------------------------------------------- | ------------------------------------------------------- |
| `store`              | `STORE`              | (none)                                         | The place that keeps the records.                       |
| `scope`              | `SCOPE`              | the signed-in user (Django), else none         | Gives the id of the user of a request.                  |
| `methods`            | `METHODS`            | `("POST", "PATCH")`                            | The methods to protect.                                 |
| `required`           | `REQUIRED`           | `False`                                        | `True`, a list of paths, or a function of path, method. |
| `ttl`                | `TTL`                | 24 hours                                       | How long a saved response stays, in seconds.            |
| `lock_timeout`       | `LOCK_TIMEOUT`       | 60 seconds                                     | How long a request in flight holds its key, in seconds. |
| `save_server_errors` | `SAVE_SERVER_ERRORS` | `False`                                        | Save a 5xx response too.                                |
| `max_body_bytes`     | `MAX_BODY_BYTES`     | 10 MiB                                         | A bigger request passes with no protection.             |
| `max_response_bytes` | `MAX_RESPONSE_BYTES` | 1 MiB                                          | A bigger response is replayed with an empty body.       |
| `save_headers`       | `SAVE_HEADERS`       | `()`                                           | More response headers to save. Never `Set-Cookie`.      |
| `on_event`           | `ON_EVENT`           | warnings for `too-large` and `anonymous-scope` | Gets each `IdempotencyEvent`, for logs and metrics.     |

A time is a number of seconds or a `datetime.timedelta`. With no user, the scope is the SHA-256
of the `Authorization` header. With no `Authorization` header, the scope is `anonymous`.

## Events and logs

The middleware sends an `IdempotencyEvent` for each step: `claimed`, `replayed`, `saved`,
`released`, `in-progress`, `key-reused`, `missing-key`, `invalid-key`, `too-large` and
`anonymous-scope`. An event has the method, the path, the store key and the duration in
seconds. It never has the key of the client.

The default `on_event` writes to the logger `formwright_idempotency`. It writes a debug line for
each event. It writes a warning for `too-large`, and one time for `anonymous-scope` on a
required route.

## Stores

| Store                  | For                         | Install                                  |
| ---------------------- | --------------------------- | ---------------------------------------- |
| `MemoryStore`          | WSGI, Django, one process   | (nothing)                                |
| `AsyncMemoryStore`     | ASGI, one process           | (nothing)                                |
| `RedisStore`           | WSGI, Django                | `[redis]`                                |
| `AsyncRedisStore`      | ASGI                        | `[redis]`                                |
| `SQLAlchemyStore`      | WSGI, Django                | `[sqlalchemy]`                           |
| `AsyncSQLAlchemyStore` | ASGI                        | `[sqlalchemy]` and `sqlalchemy[asyncio]` |
| `DjangoStore`          | Django, the database of ORM | `[django]`                               |

Each store is in `formwright_idempotency.stores`. A memory store loses its records when the
process stops. Do not use it with more than one process.

### Redis

```python
from formwright_idempotency.stores import AsyncRedisStore, RedisStore

store = RedisStore(url="redis://127.0.0.1:6379/0")
store = AsyncRedisStore(url="redis://127.0.0.1:6379/0", prefix="idempotency:")
```

You can also give a client: `RedisStore(redis.Redis(...))`. Each record is one key,
`idempotency:<store key>`, with a JSON value. A claim is `SET NX PX`. Redis deletes a record at
its expiry. The stores of the other languages of Formwright use the same keys and values.

### SQL

```python
from sqlalchemy import create_engine
from sqlalchemy.ext.asyncio import create_async_engine

from formwright_idempotency.stores import AsyncSQLAlchemyStore, SQLAlchemyStore

store = SQLAlchemyStore(create_engine("postgresql+psycopg://app@db/app"))
store = AsyncSQLAlchemyStore(create_async_engine("postgresql+psycopg://app@db/app"))
```

The stores use SQLAlchemy Core and the table `idempotency_records`. Make the table in one of
these ways:

- Alembic: copy `formwright_idempotency/migrations/alembic_idempotency_records.py` into the
  `versions` folder. Set its `down_revision` to your current head.
- No migration tool: call `store.create_table()` (`await` it for the async store).

On PostgreSQL and SQLite, a claim is one `INSERT ... ON CONFLICT DO UPDATE ... WHERE
expires_at < now`. On the other databases, a claim is an `INSERT`, then an `UPDATE` of an
expired record.

`store.purge()` deletes the expired records, and returns their number. Run it from a scheduled
job. Django has the command `purge_idempotency_records` for it. For FastAPI, write a script:

```python
import asyncio

from sqlalchemy.ext.asyncio import create_async_engine

from formwright_idempotency.stores import AsyncSQLAlchemyStore


async def purge() -> None:
    engine = create_async_engine("postgresql+psycopg://app@db/app")
    deleted = await AsyncSQLAlchemyStore(engine).purge()
    await engine.dispose()
    print(f"Deleted {deleted} expired idempotency records.")


asyncio.run(purge())
```

### Django

Add `"formwright_idempotency.django"` to `INSTALLED_APPS`, then run `python manage.py migrate`.
The migration makes the table `idempotency_records`. Set the store:

```python
FORMWRIGHT_IDEMPOTENCY = {
    "STORE": "formwright_idempotency.stores.DjangoStore",
    "STORE_OPTIONS": {"using": "default"},
}
```

`python manage.py purge_idempotency_records` deletes the expired records. Run it from a
scheduled job.

## A middleware of your own

`IdempotencyEngine` (blocking store) and `AsyncIdempotencyEngine` (async store) have no
framework. Call `begin` before the handler. It returns `Pass`, `Respond` (a replay or a problem)
or `Proceed` with a ticket. After the handler, call `finish` with the response. On an exception,
call `abort`. The vectors in `protocol/vectors` of the repository give each rule of the
protocol.

## Supported versions

CI tests the package on two lanes. The lanes come from `protocol/support.json` of the
repository:

| Lane       | Python | Django | FastAPI | Flask |
| ---------- | ------ | ------ | ------- | ----- |
| `newest`   | 3.14   | 6.1    | 0.165   | 3.1   |
| `previous` | 3.13   | 5.2    | 0.115   | 2.3   |

Each lane runs ruff, mypy, pytest with Redis and PostgreSQL, and the six conformance apps. The
package installs on Python 3.10 and Django 4.2 or later, but CI does not test versions older
than the previous lane.

## Development

```bash
uv sync
uv run pytest
uv run mypy
uv run ruff check
uv run ruff format --check
```

Set `FW_IDEM_REDIS_URL` and `FW_IDEM_POSTGRES_URL` to also run the tests of the Redis and
PostgreSQL stores. Each test run uses its own key prefix and its own schema, and deletes them at
the end. `uv run python bench/fw2.py` measures one upload of 10 MiB through each framework.
`CI.md` gives the commands for CI.
