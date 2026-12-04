# CI for the C# packages

These commands run on Ubuntu 24.04 (GitHub Actions `ubuntu-latest`), from the repository root.
They install the toolchain, start the services, run the unit tests and run the conformance
suite. The workflow is `.github/workflows/idempotency-dotnet.yml`.

## The lanes

CI runs the unit tests and the conformance apps on each lane of `protocol/support.json` (NFR-5 of
the plan). ASP.NET Core ships with .NET, so a lane is one .NET version:

| Lane     | .NET and ASP.NET Core | Target framework | EF Core | Npgsql EF Core provider |
| -------- | --------------------- | ---------------- | ------- | ----------------------- |
| newest   | 11.0                  | `net11.0`        | 11.0    | 11.0                    |
| previous | 10.0                  | `net10.0`        | 10.0    | 10.0                    |

Each project targets the two frameworks (`FormwrightTargetFrameworks` in
`Directory.Build.props`). `Directory.Packages.props` gives the EF Core and ASP.NET Core package
versions of each target framework. When .NET gets a new major, change the `dotnet` block of
`protocol/support.json`, the target frameworks and the package versions together.

## The toolchain

The build of the two target frameworks needs the .NET 11 SDK. The `net10.0` tests and apps need
the .NET 10 runtime. Install the two SDKs in one folder. The Ubuntu 24.04 feed does not have
.NET 11, so use the install script of Microsoft:

```sh
curl -fsSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh
bash /tmp/dotnet-install.sh --channel 10.0 --install-dir "$HOME/.dotnet"
bash /tmp/dotnet-install.sh --channel 11.0 --install-dir "$HOME/.dotnet"
export DOTNET_ROOT="$HOME/.dotnet" PATH="$HOME/.dotnet:$PATH"
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
dotnet --list-sdks
```

On a GitHub runner, `actions/setup-dotnet` with `dotnet-version: 10.0.x` and `11.0.x` does the
same. `dotnet` uses the newest SDK, so the .NET 11 SDK builds the two target frameworks.

To build one lane with one SDK, set `FormwrightTargetFrameworks`. For example, with only the
.NET 10 SDK of the Ubuntu feed:

```sh
sudo apt-get install -y dotnet-sdk-10.0
export FormwrightTargetFrameworks=net10.0
```

MSBuild reads the variable from the environment, so each command below then builds `net10.0`
only. The image `mcr.microsoft.com/dotnet/sdk:11.0` has the .NET 11 SDK. Run it with
`--network host` to reach the services.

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
dotnet test dotnet/Formwright.Idempotency.sln --no-build --framework net11.0
dotnet test dotnet/Formwright.Idempotency.sln --no-build --framework net10.0
```

CI runs `dotnet test` one time, with the target framework of the lane. With no `--framework`,
`dotnet test` runs the tests on each target framework. The build writes its output to
`dotnet/dist/`. The root `.gitignore` and `.prettierignore` ignore that folder.

## The conformance suite

The start command of each entry builds the conformance app in Release, then starts it. It uses
the target framework in `FW_IDEM_DOTNET_FRAMEWORK`. The default is `net11.0`, the newest lane.

```sh
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
FW_IDEM_DOTNET_FRAMEWORK=net11.0 pnpm conformance --server aspnet --server aspnet-redis --server aspnet-sql
FW_IDEM_DOTNET_FRAMEWORK=net10.0 pnpm conformance --server aspnet --server aspnet-redis --server aspnet-sql
```

The app of a lane is in `dotnet/dist/bin/Formwright.Idempotency.Conformance/release_<framework>/`.

## The measurements

These commands are for a person. CI does not need them.

```sh
pnpm conformance --server aspnet --bench
pnpm conformance --server aspnet-redis --server aspnet-sql --bench --bench-limit 5
dotnet run -c Release --project dotnet/bench/Formwright.Idempotency.Fw2 -f net11.0 -- 20
```
