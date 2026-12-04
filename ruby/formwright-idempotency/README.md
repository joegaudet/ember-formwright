# formwright-idempotency

The Ruby server part of idempotent submits, for Rails and each Rack app. A POST or a PATCH with
an `Idempotency-Key` header runs one time. A retry with the same key and the same body gets the
first response again, with the header `Idempotent-Replayed: true`. The gem follows the IETF draft
[draft-ietf-httpapi-idempotency-key-header-09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-09)
and the Idempotency Protocol of Formwright. It gives the same answers as
`@ember-formwright/idempotency`, and passes the same vectors and the same conformance suite.

The gem needs Ruby 3.2 or later and Rack 2.2 or 3. CI tests two lanes:

| Lane     | Ruby | Rails | Rack |
| -------- | ---- | ----- | ---- |
| newest   | 4.0  | 8.1   | 3.2  |
| previous | 3.4  | 7.2   | 2.2  |

```ruby
# Gemfile
gem "formwright-idempotency"
gem "redis" # only for RedisStore
```

## Rails

The Railtie adds the middleware when you set a store. Put the settings in
`config/application.rb`:

```ruby
config.idempotency.store = Formwright::Idempotency::MemoryStore.new
config.idempotency.required = ["/payments"]
```

The default scope is the id of the Warden user (`env["warden"]&.user`), as Devise sets it. With
no user, the scope is a hash of the `Authorization` header, else anonymous. To use another
principal, set a scope. The scope gets the `Rack::Request`:

```ruby
config.idempotency.scope = ->(request) { request.get_header("HTTP_X_USER") }
```

The Railtie puts the middleware at the end of the middleware stack, after the session and Warden.
The default `on_event` writes one debug line to `Rails.logger` for each event. It writes a
warning for `too-large` and `anonymous-scope`.

To require a key on some actions only, use `idempotent` in a controller. It takes the options of
`before_action`:

```ruby
class PaymentsController < ApplicationController
  idempotent only: :create
end
```

A request to such an action with no key gets 400 `missing-key`.

If no store is set, the Railtie writes a warning and adds no middleware. Set the store to
`false` to turn the Railtie off with no warning, for example when you add the middleware
yourself.

## Rack

Add the middleware to `config.ru`. This works for Sinatra, Hanami, Roda and each other Rack app:

```ruby
require "formwright/idempotency"

use Formwright::Idempotency::Middleware,
    store: Formwright::Idempotency::MemoryStore.new,
    scope: ->(request) { request.get_header("HTTP_X_USER") },
    required: ["/payments"]
run MyApp
```

Put the middleware after the middleware that sets the user, so that the scope finds the user.

## Answers

| Request                                     | Answer                                                    |
| ------------------------------------------- | --------------------------------------------------------- |
| A new key                                   | The handler runs. The middleware saves its response.      |
| The same key and body, after the first one  | The saved response, with `Idempotent-Replayed: true`.     |
| The same key and body, during the first one | 409 `in-progress`, with `Retry-After: 1`.                 |
| The same key and another body               | 422 `key-reused`.                                         |
| No key, on a path in `required`             | 400 `missing-key`.                                        |
| A key out of the format                     | 400 `invalid-key`.                                        |
| A 5xx, 408, 425 or 429 of the handler       | The middleware deletes the record, so a retry runs again. |
| An exception of the handler                 | The middleware deletes the record, then raises again.     |

Each error is an RFC 9457 problem (`application/problem+json`). A key is 16 to 255 characters
from `A-Z`, `a-z`, `0-9`, `.`, `_`, `:` and `-`. The middleware joins the key with the scope, the
method and the path. Thus two users with one key get two records.

## Options

The Rails settings and the keyword arguments of the middleware have the same names. Each time
is in seconds. A number or an `ActiveSupport::Duration` is correct.

| Option               | Default                                        | Meaning                                                   |
| -------------------- | ---------------------------------------------- | --------------------------------------------------------- |
| `store`              | (none)                                         | The place that keeps the records.                         |
| `scope`              | the Warden user, else `Authorization`          | Gets the `Rack::Request` and gives the principal.         |
| `methods`            | `["POST", "PATCH"]`                            | The methods to protect.                                   |
| `required`           | `false`                                        | `true`, a list of paths, or a callable `(path, method)`.  |
| `ttl`                | `86_400` (24 hours)                            | How long a saved response stays.                          |
| `lock_timeout`       | `60`                                           | How long a request in flight holds its key.               |
| `save_server_errors` | `false`                                        | Save a 5xx response too.                                  |
| `max_body_bytes`     | `10_485_760` (10 MiB)                          | A bigger request passes with no protection.               |
| `max_response_bytes` | `1_048_576` (1 MiB)                            | A bigger response is replayed with an empty body.         |
| `save_headers`       | `[]`                                           | More response headers to save. Never `Set-Cookie`.        |
| `on_event`           | warnings for `too-large` and `anonymous-scope` | Gets each `Formwright::Idempotency::Event`, for logs.     |
| `logger`             | (none)                                         | Rack only. Gets a debug line for each event, as in Rails. |

`methods` is also a method of each Ruby object. To read it from `config.idempotency`, use
`config.idempotency[:methods]`. The same is true for `store`.

## Stores

| Store               | Use it for                                                                  |
| ------------------- | --------------------------------------------------------------------------- |
| `MemoryStore`       | One process. It is safe for each thread of Puma.                            |
| `RedisStore`        | Each process and each server. It needs the `redis` gem.                     |
| `ActiveRecordStore` | Each process and each server, in PostgreSQL or SQLite, with no new service. |

A server that forks workers, for example Puma in cluster mode, does not share a `MemoryStore`.
Use `RedisStore` or `ActiveRecordStore` there.

### RedisStore

```ruby
config.idempotency.store = Formwright::Idempotency::RedisStore.new(Redis.new(url: ENV.fetch("REDIS_URL")))
```

Give a `Redis` client, or a connection pool that has `with`. Each record is one key,
`idempotency:<store key>`. Set `prefix:` to use another prefix. Redis deletes each record at its
expiry.

### ActiveRecordStore

Make the table, then set the store:

```bash
bin/rails generate formwright:idempotency:install
bin/rails db:migrate
```

```ruby
config.idempotency.store = Formwright::Idempotency::ActiveRecordStore.new
```

The generator writes the migration of the `idempotency_records` table. The store uses the
connection of `ActiveRecord::Base`. To use another table or another database, give a model:
`ActiveRecordStore.new(model: MyRecord)`. The clock of each app server gives the time, so keep
the clocks of the servers the same.

A claim replaces an expired record of its own key. The other expired rows stay. Delete them
from a job:

```ruby
Formwright::Idempotency::ActiveRecordStore.new.delete_expired
```

## The request body

The middleware reads the raw body to make the fingerprint. Then it gives the handler the same
bytes in `rack.input`, so Rails and Rack still parse JSON, forms and multipart uploads. A body
over `max_body_bytes` passes with no protection, and the middleware reads no more of it than
the limit plus one byte. For multipart/form-data, the fingerprint uses each part and not the
boundary. Thus a retry from a browser with a new boundary gets the replay.

## Events

`on_event` gets a `Formwright::Idempotency::Event` with `type`, `request_method`, `path`,
`store_key` and `duration` (in milliseconds). The types are `claimed`, `saved`, `released`,
`replayed`, `in-progress`, `key-reused`, `missing-key`, `invalid-key`, `too-large` and
`anonymous-scope`. The middleware sends `anonymous-scope` one time for each middleware.

## A middleware of your own

`Formwright::Idempotency::Engine` has no framework. Call `begin` before the handler. It returns
`:pass`, `:respond` (a replay or a problem) or `:proceed`. After the handler, call `finish` with
the response, or `abort` on an exception. `Formwright::Idempotency::Middleware` is an example.

## Tests

```bash
bundle install
bundle exec rspec
```

The specs of `RedisStore` and of PostgreSQL run only when `FW_IDEM_REDIS_URL` and
`FW_IDEM_POSTGRES_URL` are set.

Each CI lane has a Gemfile and a lockfile in `gemfiles/`. To run the specs on a lane, set
`BUNDLE_GEMFILE` to the absolute path of its Gemfile, and use the Ruby of the lane:

```bash
export BUNDLE_GEMFILE="$PWD/gemfiles/previous.gemfile"
bundle install
bundle exec rspec
```

`CI.md` tells how a lane gets its gems, and how to change a lane. It also gives the commands of
the conformance suite.

The plan: [Idempotent submits](https://joegaudet.com/ember-formwright/docs/prd/2026-12-04-idempotent-submits/).
