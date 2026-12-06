# formwright/idempotency

The server part of idempotent submits, for PHP. A POST or a PATCH with an `Idempotency-Key` header
runs one time. A retry with the same key and the same body gets the first response again, with the
header `Idempotent-Replayed: true`. The package follows the IETF draft
[draft-ietf-httpapi-idempotency-key-header-09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-09)
and version 1 of the Formwright Idempotency Protocol.

| Package                          | Use it for                                          |
| -------------------------------- | --------------------------------------------------- |
| `formwright/idempotency`         | The engine, a PSR-15 middleware and the stores.     |
| `formwright/idempotency-laravel` | Laravel 12 and 13: a route middleware.              |
| `formwright/idempotency-symfony` | Symfony 7.4 and 8: a bundle with an event listener. |

```bash
composer require formwright/idempotency
```

The package needs PHP 8.2 or later.

## A PSR-15 app (Slim, Mezzio)

Add the middleware with a store and two PSR-17 factories:

```php
use Formwright\Idempotency\EngineOptions;
use Formwright\Idempotency\Psr15\IdempotencyMiddleware;
use Formwright\Idempotency\Store\RedisStore;
use Nyholm\Psr7\Factory\Psr17Factory;
use Psr\Http\Message\ServerRequestInterface;

$psr17 = new Psr17Factory();
$app->add(new IdempotencyMiddleware(
    new EngineOptions(store: RedisStore::fromUrl('redis://127.0.0.1:6379'), required: ['/payments']),
    $psr17,
    $psr17,
    scope: fn (ServerRequestInterface $request) => $request->getAttribute('user_id'),
));
```

The `scope` function gives the principal of a request, for example a user id. With no scope, or when
it gives null, the middleware uses a hash of the `Authorization` header.

## An HttpFoundation app

`HttpFoundationAdapter` runs the engine on Symfony HttpFoundation requests and responses. The
Laravel package and the Symfony bundle use it. Call `begin` before the controller, then `finish`
with the response, or `abort` on an exception:

```php
use Formwright\Idempotency\HttpFoundation\HttpFoundationAdapter;

$begin = $adapter->begin($request, fn ($request) => $userId);
if ($begin->action === 'respond') {
    return HttpFoundationAdapter::toResponse($begin->response);
}
if ($begin->action === 'pass') {
    return $controller($request);
}
try {
    $response = $controller($request);
} catch (Throwable $error) {
    $adapter->abort($begin->ticket);
    throw $error;
}

return $adapter->finish($begin->ticket, $response);
```

## The answers

| Request                                     | Answer                                                    |
| ------------------------------------------- | --------------------------------------------------------- |
| A new key                                   | The handler runs. The middleware saves its response.      |
| The same key and body, after the first one  | The saved response, with `Idempotent-Replayed: true`.     |
| The same key and body, during the first one | 409 `in-progress`, with `Retry-After: 1`.                 |
| The same key and another body               | 422 `key-reused`.                                         |
| No key, on a route in `required`            | 400 `missing-key`.                                        |
| A key out of the format                     | 400 `invalid-key`.                                        |
| A 5xx, 408, 425 or 429 of the handler       | The middleware deletes the record, so a retry runs again. |
| An exception in the handler                 | The middleware deletes the record, so a retry runs again. |

Each error is an RFC 9457 problem (`application/problem+json`). A key is 16 to 255 characters from
`A-Z`, `a-z`, `0-9`, `.`, `_`, `:` and `-`. The middleware joins the key with the principal, so two
users with one key get two records.

## Options

Give the options to `EngineOptions` as named arguments. Each time is in milliseconds.

| Option             | Default                                        | Meaning                                                    |
| ------------------ | ---------------------------------------------- | ---------------------------------------------------------- |
| `store`            | (none)                                         | The place that keeps the records.                          |
| `methods`          | `['POST', 'PATCH']`                            | The methods to protect.                                    |
| `required`         | `false`                                        | `true`, a list of paths, or a function of path and method. |
| `ttl`              | `86_400_000` (24 hours)                        | How long a saved response stays.                           |
| `lockTimeout`      | `60_000` (60 seconds)                          | How long a request in flight holds its key.                |
| `saveServerErrors` | `false`                                        | Save a 5xx response too.                                   |
| `maxBodyBytes`     | `10_485_760` (10 MiB)                          | A bigger request passes with no protection.                |
| `maxResponseBytes` | `1_048_576` (1 MiB)                            | A bigger response is replayed with an empty body.          |
| `saveHeaders`      | `[]`                                           | More response headers to save. Never `Set-Cookie`.         |
| `onEvent`          | warnings for `too-large` and `anonymous-scope` | Gets each `IdempotencyEvent`, for logs and metrics.        |
| `logger`           | `null`                                         | A PSR-3 logger for the default `onEvent`.                  |

The default `onEvent` writes a debug line to the logger for each event. It writes a warning for
`too-large` and `anonymous-scope`. With no logger, it writes the two warnings to the PHP error log.
The engine reports `anonymous-scope` one time. Under PHP-FPM, each request makes a new engine, so
the warning can come once for each request.

## Stores

| Store         | Use it for                                        | Setup                                                    |
| ------------- | ------------------------------------------------- | -------------------------------------------------------- |
| `MemoryStore` | Tests, and a server with one long process.        | `new MemoryStore()`                                      |
| `RedisStore`  | More than one process or server.                  | `RedisStore::fromUrl($url)` or `new RedisStore($client)` |
| `PdoStore`    | A SQL database: Postgres, MySQL, MariaDB, SQLite. | `new PdoStore($pdo)`                                     |

PHP-FPM and `php -S` with workers have more than one process, and the processes share no memory. Use
`RedisStore` or `PdoStore` there.

`RedisStore` takes a phpredis `Redis` client, a Predis client, or a function that gives one.
`fromUrl` uses phpredis when the extension is loaded, else Predis. The store connects at its first
command, so a request with no key does not connect. Each record is one key of JSON: `<prefix><store
key>`. The JSON has the same shape in each language, so two servers in two languages can share the
records. The default prefix is `idempotency:`.

`PdoStore` takes a PDO, or a function that gives one at the first query. Set
`PDO::ERRMODE_EXCEPTION`. On SQLite, also set `PDO::ATTR_TIMEOUT` for concurrent requests. Make the
table one time:

```php
$store = new PdoStore($pdo, 'idempotency_records');
$store->createTable(); // or run the statements of PdoStore::schema('pgsql')
```

Delete the expired rows from time to time, for example each hour: `$store->prune()`. Redis deletes
its expired keys itself.

## Multipart forms

PHP reads a `multipart/form-data` body into `$_POST` and `$_FILES`, and `php://input` is then empty.
The middleware cannot hash the raw bytes of such a body. It hashes the parsed form:

1. It writes each field again as a part, in the format of a browser: fields first, in the order
   of `$_POST`.
2. It writes each file again as a part, with its file name and content type: files next, in the
   order of `$_FILES`. It reads the temporary file in chunks.
3. It uses the hash of each part, as the protocol does for the raw bytes.

A browser sends the fields before the files. For such a form, the fingerprint is the same as the
fingerprint of the raw bytes. For another order of the parts, the fingerprint is different from the
one of a server in another language. A retry of the same form gets the same fingerprint.

For each other body (JSON, form-urlencoded, raw bytes), the middleware hashes the raw bytes. The
framework keeps the body, so the handler gets it too.

## A middleware of your own

`IdempotencyEngine` has no framework. Make an `EngineRequest`, then call `begin`. It returns `pass`,
`respond` (a replay or a problem) or `proceed`. After the handler, call `finish` with a
`SavedResponse`, or `abort` on an exception. The vectors in `protocol/vectors` of the repository
give each rule of the protocol. The tests of this package run each vector.

## Tests

```bash
composer install
vendor/bin/pest
```

The store tests use Redis at `FW_IDEM_REDIS_URL` (default `redis://127.0.0.1:6379`). Set
`FW_IDEM_POSTGRES_URL` or `FW_IDEM_MYSQL_URL` to also run the store tests on Postgres or MySQL.
`php/CI.md` gives the commands for CI.
