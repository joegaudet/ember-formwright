# formwright/idempotency-laravel

The `Idempotency-Key` header for Laravel 12 and 13. A POST or a PATCH with a key runs one time. A
retry with the same key and the same body gets the first response again, with the header
`Idempotent-Replayed: true`. The rules are in the README of
[formwright/idempotency](../formwright-idempotency/README.md).

## Install

```bash
composer require formwright/idempotency-laravel
php artisan vendor:publish --tag=idempotency-migrations
php artisan migrate
```

Package discovery registers `IdempotencyServiceProvider`. The migration makes the table
`idempotency_records` of the default store. The package needs PHP 8.3 or later.

To change the options, publish the config file `config/idempotency.php`:

```bash
php artisan vendor:publish --tag=idempotency-config
```

## Setup

Add the route middleware `idempotent` to the routes to protect:

```php
use Illuminate\Support\Facades\Route;

Route::post('/orders', StoreOrder::class)->middleware('idempotent');
Route::post('/payments', StorePayment::class)->middleware('idempotent:required');
```

The conformance app of the repository puts each route in one group:

```php
Route::middleware('idempotent')->group(function () {
    Route::any('/{path}', fn (Request $request) => $handler->handle($request))->where('path', '.*');
});
```

| Middleware            | Meaning                                                              |
| --------------------- | -------------------------------------------------------------------- |
| `idempotent`          | The `required` option of the config applies.                         |
| `idempotent:required` | The route refuses a request with no key (400).                       |
| `idempotent:optional` | The route accepts a request with no key, also with `required: true`. |

The middleware also releases the key when the handler throws an exception, so a retry runs again.

## The scope

The default principal is `Auth::id()`. With no user, the middleware uses a hash of the
`Authorization` header. To use another principal, set a function in the `boot` method of a service
provider. The conformance app uses the `X-User` header:

```php
use Formwright\Idempotency\Laravel\Idempotency;
use Illuminate\Http\Request;

Idempotency::scopeUsing(fn (Request $request) => $request->header('X-User'));
```

## Options

The options are in `config/idempotency.php`. Each time is in milliseconds.

| Option               | Default                 | Meaning                                                      |
| -------------------- | ----------------------- | ------------------------------------------------------------ |
| `store`              | `database`              | `database`, `redis`, `memory`, or the class name of a store. |
| `connection`         | `null`                  | The database connection of the `database` store.             |
| `table`              | `idempotency_records`   | The table of the `database` store.                           |
| `redis_connection`   | `default`               | The Redis connection of the `redis` store.                   |
| `prefix`             | `idempotency:`          | The key prefix of the `redis` store.                         |
| `methods`            | `['POST', 'PATCH']`     | The methods to protect.                                      |
| `required`           | `false`                 | Refuse a request with no key: `true`, or a list of paths.    |
| `ttl`                | `86_400_000` (24 hours) | How long a saved response stays.                             |
| `lock_timeout`       | `60_000` (60 seconds)   | How long a request in flight holds its key.                  |
| `save_server_errors` | `false`                 | Save a 5xx response too.                                     |
| `max_body_bytes`     | `10_485_760` (10 MiB)   | A bigger request passes with no protection.                  |
| `max_response_bytes` | `1_048_576` (1 MiB)     | A bigger response is replayed with an empty body.            |
| `save_headers`       | `[]`                    | More response headers to save. Never `Set-Cookie`.           |

The environment variables `IDEMPOTENCY_STORE`, `IDEMPOTENCY_DB_CONNECTION` and
`IDEMPOTENCY_REDIS_CONNECTION` set the first options.

## Stores

| `store`    | Records                                                               |
| ---------- | --------------------------------------------------------------------- |
| `database` | The table of the migration, on a connection of `config/database.php`. |
| `redis`    | Keys of JSON, on a connection of `config/database.php`.               |
| `memory`   | The memory of one process. Use it in tests only.                      |

The `database` store gets the PDO of the Laravel connection at its first query. It works on
Postgres, MySQL, MariaDB and SQLite. The `redis` store gets the client of the Laravel connection at
its first command. So a request with no key does not connect.

PHP-FPM opens a new database connection for each request. On Postgres, the connection costs more
than the store. Use a persistent connection to keep it between requests, as the conformance app
does:

```php
// config/database.php
'pgsql' => [
    // ...
    'options' => [PDO::ATTR_PERSISTENT => true],
],
```

Delete the expired rows of the `database` store each hour:

```php
use Illuminate\Support\Facades\Schedule;

Schedule::command('idempotency:prune')->hourly();
```

## Events

By default, each event writes a debug line to the Laravel log. The events `too-large` and
`anonymous-scope` write a warning. To send the events to your metrics, set a function:

```php
use Formwright\Idempotency\IdempotencyEvent;
use Formwright\Idempotency\Laravel\Idempotency;

Idempotency::onEventUsing(function (IdempotencyEvent $event) {
    Metrics::increment("idempotency.{$event->type}");
});
```

## Multipart forms

PHP reads a multipart form into `$_POST` and `$_FILES`. The middleware then hashes the parsed form.
The README of `formwright/idempotency` tells how.

## Tests

```bash
composer install
vendor/bin/pest
```

The test of the `redis` store uses Redis at `FW_IDEM_REDIS_URL` (default `redis://127.0.0.1:6379`).
`php/CI.md` gives the commands for CI and for the conformance apps.
