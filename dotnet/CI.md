# CI for the C# packages

These commands run on Ubuntu 24.04 (GitHub Actions `ubuntu-latest`), from the repository root.
They install the toolchain, start the services, run the unit tests and run the conformance
suite.

## The toolchain

The build uses the .NET 10 SDK. The libraries and the tests target `net8.0` and `net10.0`, so
the tests also need the .NET 8 runtime. The Ubuntu feed has both SDKs.

```sh
sudo apt-get update
sudo apt-get install -y dotnet-sdk-8.0 dotnet-sdk-10.0
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
dotnet --list-sdks
```

On a GitHub runner, `actions/setup-dotnet` with `dotnet-version: 8.0.x` and `10.0.x` is an
alternative to apt. Do not mix the two in one job.

## The services

The Redis and the Postgres tests run only when their variables are set. Without them, xUnit
reports those tests as skipped.

```sh
docker run -d --name fw-idem-redis -p 6379:6379 redis:7
docker run -d --name fw-idem-postgres -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
until docker exec fw-idem-postgres pg_isready -U postgres; do sleep 1; done
docker exec fw-idem-postgres createdb -U postgres fw_idem_dotnet
export FW_IDEM_REDIS_URL=redis://127.0.0.1:6379
export FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_dotnet
```

The tests apply the EF Core migration to `fw_idem_dotnet`. The Redis tests use a random key
prefix for each test.

## The dependencies, the build and the unit tests

```sh
dotnet restore dotnet/Formwright.Idempotency.sln
dotnet build dotnet/Formwright.Idempotency.sln --no-restore
dotnet test dotnet/Formwright.Idempotency.sln --no-build
```

`dotnet test` runs the tests one time on `net8.0` and one time on `net10.0`. The build writes
its output to `dotnet/dist/`. The root `.gitignore` and `.prettierignore` ignore that folder.

## The conformance suite

Each entry builds the conformance app in Release, then starts it.

```sh
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
pnpm conformance --server aspnet --server aspnet-redis --server aspnet-sql
```

## The measurements

These commands are for a person. CI does not need them.

```sh
pnpm conformance --server aspnet --bench
pnpm conformance --server aspnet-redis --server aspnet-sql --bench --bench-limit 5
dotnet run -c Release --project dotnet/bench/Formwright.Idempotency.Fw2 -- 20
```
