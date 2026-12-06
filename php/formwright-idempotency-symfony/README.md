# formwright/idempotency-symfony

The `Idempotency-Key` header for Symfony 7.4 and 8. A POST or a PATCH with a key runs one time. A
retry with the same key and the same body gets the first response again, with the header
`Idempotent-Replayed: true`. The rules are in the README of
[formwright/idempotency](../formwright-idempotency/README.md).

## Install

```bash
composer require formwright/idempotency-symfony
```

Add the bundle to `config/bundles.php`:

```php
return [
    // ...
    Formwright\Idempotency\Symfony\FormwrightIdempotencyBundle::class => ['all' => true],
];
```

The default store is a table of the default Doctrine DBAL connection. Make the table with the
migration of the bundle. The bundle adds its folder to the migrations of DoctrineMigrationsBundle:

```bash
php bin/console doctrine:migrations:migrate
```

With Doctrine ORM, tell `doctrine:migrations:diff` to ignore the table:

```yaml
# config/packages/doctrine.yaml
doctrine:
  dbal:
    schema_filter: ~^(?!idempotency_records$)~
```

The package needs PHP 8.2 or later. Symfony 8 needs PHP 8.4.

## Setup

The bundle adds an event listener to each main request. It needs no change to the controllers. Write
the config in `config/packages/formwright_idempotency.yaml`:

```yaml
formwright_idempotency:
  store: doctrine
  required: ['/payments']
```

The conformance app of the repository writes the same config in PHP:

```php
$container->extension('formwright_idempotency', [
    'store' => 'doctrine',
    'required' => ['/required'],
    'scope' => 'conformance.scope',
]);
```

A route can change the `required` option with the route default `_idempotency`:

```php
#[Route('/payments', methods: ['POST'], defaults: ['_idempotency' => 'required'])]
```

| `_idempotency` | Meaning                                                              |
| -------------- | -------------------------------------------------------------------- |
| `required`     | The route refuses a request with no key (400).                       |
| `optional`     | The route accepts a request with no key, also with `required: true`. |
| `false`        | The route has no protection.                                         |

The listener runs on `kernel.request` after the router and the firewall (priority 0). It runs on
`kernel.response` after the other listeners (priority -1024), and on `kernel.exception` (priority
1024). An exception releases the key, so a retry runs again. A sub-request has no protection of its
own.

## The scope

The default principal is the user identifier of the security token. With no user, or with no
security component, the listener uses a hash of the `Authorization` header. To use another
principal, name an invokable service. The conformance app uses the `X-User` header:

```php
use Symfony\Component\HttpFoundation\Request;

final class UserHeader
{
    public function __invoke(Request $request): ?string
    {
        return $request->headers->get('X-User');
    }
}
```

```yaml
formwright_idempotency:
  scope: App\Idempotency\UserHeader
```

## Options

Each time is in milliseconds.

| Option               | Default               | Meaning                                                       |
| -------------------- | --------------------- | ------------------------------------------------------------- |
| `store`              | `doctrine`            | `doctrine`, `redis`, `memory`, or the id of a store service.  |
| `connection`         | `null`                | The Doctrine DBAL connection of the `doctrine` store.         |
| `table`              | `idempotency_records` | The table of the `doctrine` store.                            |
| `redis_url`          | `null`                | The URL of the `redis` store, for example `%env(REDIS_URL)%`. |
| `redis_client`       | `null`                | The id of a phpredis `Redis` or Predis client service.        |
| `prefix`             | `idempotency:`        | The key prefix of the `redis` store.                          |
| `methods`            | `['POST', 'PATCH']`   | The methods to protect.                                       |
| `required`           | `false`               | Refuse a request with no key: `true`, or a list of paths.     |
| `ttl`                | `86400000` (24 hours) | How long a saved response stays.                              |
| `lock_timeout`       | `60000` (60 seconds)  | How long a request in flight holds its key.                   |
| `save_server_errors` | `false`               | Save a 5xx response too.                                      |
| `max_body_bytes`     | `10485760` (10 MiB)   | A bigger request passes with no protection.                   |
| `max_response_bytes` | `1048576` (1 MiB)     | A bigger response is replayed with an empty body.             |
| `save_headers`       | `[]`                  | More response headers to save. Never `Set-Cookie`.            |
| `scope`              | `null`                | The id of a service that gives the principal of a request.    |
| `on_event`           | `null`                | The id of a service that gets each `IdempotencyEvent`.        |

## Stores

| `store`    | Records                                                                      |
| ---------- | ---------------------------------------------------------------------------- |
| `doctrine` | The table of the migration, on a Doctrine DBAL connection with a PDO driver. |
| `redis`    | Keys of JSON, on the Redis of `redis_url` or of `redis_client`.              |
| `memory`   | The memory of one process. Use it in tests only.                             |

The `doctrine` store needs DoctrineBundle and a PDO driver: `pdo_pgsql`, `pdo_mysql` or
`pdo_sqlite`. It gets the PDO of the connection at its first query. The `redis` store connects at
its first command. So a request with no key does not connect.

PHP-FPM opens a new database connection for each request. On Postgres, the connection costs more
than the store. Use a persistent connection to keep it between requests, as the conformance app
does:

```yaml
doctrine:
  dbal:
    url: '%env(DATABASE_URL)%'
    options:
      !php/const PDO::ATTR_PERSISTENT: true
```

With another `table`, copy the migration `migrations/Version20261204000000.php` into the app and
change the name. Delete the expired rows of the `doctrine` store each hour, for example from cron:

```bash
php bin/console idempotency:prune
```

## Events

By default, each event writes a debug line to the `logger` service. The events `too-large` and
`anonymous-scope` write a warning. The bundle tags the engine with the Monolog channel
`idempotency`. To send the events to your metrics, name an invokable service in `on_event`:

```php
use Formwright\Idempotency\IdempotencyEvent;

final class IdempotencyMetrics
{
    public function __invoke(IdempotencyEvent $event): void
    {
        // Count $event->type.
    }
}
```

## Multipart forms

PHP reads a multipart form into `$_POST` and `$_FILES`. The listener then hashes the parsed form.
The README of `formwright/idempotency` tells how.

## Tests

```bash
composer install
vendor/bin/pest
```

The tests of the `redis` store use Redis at `FW_IDEM_REDIS_URL` (default `redis://127.0.0.1:6379`).
`php/CI.md` gives the commands for CI and for the conformance apps.
