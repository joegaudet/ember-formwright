# CI of the Java packages

These are the commands for Ubuntu 24.04 (GitHub Actions `ubuntu-latest`). Run each command from
the repository root, unless the step says otherwise.

## 1. Install the toolchain

The packages need a JDK 21 or later. The Gradle wrapper (`java/gradlew`) downloads Gradle 9.9.3.

```bash
sudo apt-get update
sudo apt-get install -y openjdk-21-jdk-headless
java -version
```

In GitHub Actions, `actions/setup-java` with `distribution: temurin`, `java-version: 21` and
`cache: gradle` does the same.

## 2. Start the services

The Redis tests and the Postgres tests need a running server. As service containers:

```yaml
services:
  redis:
    image: redis:7
    ports: ['6379:6379']
  postgres:
    image: postgres:16
    env:
      POSTGRES_PASSWORD: postgres
    ports: ['5432:5432']
    options: >-
      --health-cmd pg_isready --health-interval 5s --health-timeout 5s --health-retries 10
```

Then make the database of the Java packages:

```bash
PGPASSWORD=postgres psql -h 127.0.0.1 -U postgres -c 'CREATE DATABASE fw_idem_java'
```

## 3. Download the dependencies and run the unit tests

```bash
cd java
export FW_IDEM_REDIS_URL=redis://127.0.0.1:6379
export FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_java
./gradlew build --console=plain
```

`build` compiles each module with each lint warning as an error, runs the tests and builds the
conformance jar (`java/conformance/dist/libs/formwright-idempotency-conformance.jar`). The tests
tagged `redis` and `postgres` run only when their variable is set. Without the variable, Gradle
prints the tags that it did not run.

The previous Spring Boot major also gets the tests:

```bash
./gradlew test --console=plain -PspringBootVersion=3.5.16
```

The test results are in `java/*/dist/test-results/test/`.

## 4. Run the conformance suite

Build the jar first (step 3, or `cd java && ./gradlew :conformance:bootJar`). Then, from the
repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
pnpm conformance --server spring
FW_IDEM_REDIS_URL=redis://127.0.0.1:6379 pnpm conformance --server spring-redis
FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_java pnpm conformance --server spring-sql
```

The start command of each entry runs `./gradlew :conformance:bootJar` again. Gradle skips it when
the jar is current.

## 5. FW-2 (optional, no gate)

```bash
cd java && ./gradlew :conformance:fw2 --console=plain
```

It prints the time and the memory of one multipart POST of 10 MiB, with and with no key.
