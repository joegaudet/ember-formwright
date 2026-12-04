# CI for the Go module

These commands run the tests of `go/idempotency` on Ubuntu 24.04 (GitHub Actions
`ubuntu-latest`). Run them from the root of the repository. The module supports the two newest
Go versions: 1.26 and 1.27. Run the tests one time with each version.

## 1. Install the toolchain

Install a Go from Ubuntu and `gcc`. The race detector needs `gcc`. Then set `GOTOOLCHAIN`. Go
downloads that toolchain from the Go module proxy (`proxy.golang.org`) one time.

```bash
sudo apt-get update
sudo apt-get install -y golang-go gcc
export GOTOOLCHAIN=go1.27.4   # the second run: GOTOOLCHAIN=go1.26.11
go version                    # go version go1.27.4 linux/amd64
```

In GitHub Actions, you can use `actions/setup-go` instead, with a matrix of
`go-version: ['1.26.x', '1.27.x']`. Then set `GOTOOLCHAIN=local`, so that `go.mod` does not
select another toolchain.

## 2. Install the dependencies

```bash
cd go/idempotency
go mod download
go mod verify
```

## 3. Start the services

The Redis and Postgres tests need Redis 7 and Postgres 16. Start them with Docker:

```bash
docker run -d --name fw-redis -p 6379:6379 redis:7
docker run -d --name fw-postgres -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
until docker exec fw-postgres pg_isready -U postgres; do sleep 1; done
until docker exec fw-redis redis-cli ping; do sleep 1; done
docker exec fw-postgres psql -U postgres -c 'CREATE DATABASE fw_idem_go'
```

In GitHub Actions, you can use `services:` instead:

```yaml
services:
  redis:
    image: redis:7
    ports: ['6379:6379']
    options: --health-cmd "redis-cli ping" --health-interval 2s --health-retries 30
  postgres:
    image: postgres:16
    env:
      POSTGRES_PASSWORD: postgres
    ports: ['5432:5432']
    options: --health-cmd pg_isready --health-interval 2s --health-retries 30
```

Then create the database with the `psql` of the runner:

```bash
PGPASSWORD=postgres psql -h 127.0.0.1 -U postgres -c 'CREATE DATABASE fw_idem_go'
```

The SQL store creates its table. You do not need a migration.

## 4. Run the unit tests

```bash
cd go/idempotency
test -z "$(gofmt -l .)"
go vet ./...
go mod tidy -diff
FW_IDEM_REDIS_URL=redis://127.0.0.1:6379 \
FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_go \
  go test -race -count=1 ./...
```

With no `FW_IDEM_REDIS_URL`, the test `TestRedisStoreOnRedis` skips. With no
`FW_IDEM_POSTGRES_URL`, the tests `TestPostgresStore` and `TestPostgresStoreOnTheRealClock`
skip. In CI, set both variables, so that no test skips. Add `-json` and check that no line has
`"Action":"skip"` to make a skip fail the job.

The Redis tests use a random key prefix for each test. They do not run `FLUSHDB`.

## 5. Run the conformance suite

The conformance suite starts each app with `go run`, from `go/idempotency`. Build the module
first, so that the first start does not compile.

```bash
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
(cd go/idempotency && go build ./...)
pnpm conformance --server nethttp --server gin --server echo
FW_IDEM_REDIS_URL=redis://127.0.0.1:6379 pnpm conformance --server nethttp-redis
FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_go \
  pnpm conformance --server nethttp-sql
```

Each app must pass 38 of 38 cases. Add `--bench` to print the time that the middleware adds.
The apps use the ports 4361 (nethttp), 4362 (gin), 4363 (echo), 4461 (nethttp-redis) and 4561
(nethttp-sql).

## 6. The FW-2 measurement (not a gate)

`internal/fw2` sends 10 MiB multipart POSTs through each middleware, with a key and with no
key. Run each case in its own process:

```bash
cd go/idempotency
for framework in nethttp gin echo; do
  for key in false true; do
    go run ./internal/fw2 -framework "$framework" -key="$key" -n 50
  done
done
```
