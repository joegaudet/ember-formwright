# CI of the Java packages

These are the commands for Ubuntu 24.04 (GitHub Actions `ubuntu-latest`). Run each command from
the repository root, unless the step says otherwise. The workflow is
`.github/workflows/idempotency-java.yml`.

## The lanes

CI runs the unit tests and the conformance apps on each lane of `protocol/support.json` (NFR-5 of
the plan). A lane is one JDK and one Spring Boot version:

| Lane     | JDK | Spring Boot |
| -------- | --- | ----------- |
| newest   | 25  | 4.2.0       |
| previous | 21  | 3.5.16      |

The code compiles for Java 21 (`--release 21`) on each JDK. When Spring Boot gets a new major,
change the `java` block of `protocol/support.json`. The workflow reads its lanes from that file.

## 1. Install the toolchain

Install the JDK of the lane. The Gradle wrapper (`java/gradlew`) downloads Gradle 9.9.3.

```bash
sudo apt-get update
sudo apt-get install -y openjdk-25-jdk-headless openjdk-21-jdk-headless
export JAVA_HOME=/usr/lib/jvm/java-25-openjdk-amd64   # the newest lane
export PATH="$JAVA_HOME/bin:$PATH"
java -version
```

For the previous lane, use `/usr/lib/jvm/java-21-openjdk-amd64`. Gradle runs on the JDK in
`JAVA_HOME`. The conformance apps run on the `java` of the `PATH`. Set the two to the same JDK.

In GitHub Actions, `actions/setup-java` with `distribution: temurin`, `java-version: <JDK>` and
`cache: gradle` sets the two.

## 2. Select the Spring Boot version

The default Spring Boot version is in `java/gradle.properties`. Gradle also reads the version from
the environment. Set it for the lane:

```bash
export ORG_GRADLE_PROJECT_springBootVersion=4.2.0   # the newest lane
export ORG_GRADLE_PROJECT_springBootVersion=3.5.16  # the previous lane
```

The variable applies to each Gradle command: the build, the tests and the start command of each
conformance app. Do not use `-PspringBootVersion` for a lane. The start commands of the apps do not
get it, so the apps run on a different version.

## 3. Start the services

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

## 4. Download the dependencies and run the unit tests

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

The test results are in `java/*/dist/test-results/test/`.

## 5. Run the conformance suite

Build the jar first (step 4, or `cd java && ./gradlew :conformance:bootJar`). Then, from the
repository root, with the variables of steps 1 and 2:

```bash
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
pnpm conformance --server spring
FW_IDEM_REDIS_URL=redis://127.0.0.1:6379 pnpm conformance --server spring-redis
FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_java pnpm conformance --server spring-sql
```

The start command of each entry runs `./gradlew :conformance:bootJar` again. Gradle skips it when
the jar is current. After a change of the Spring Boot version, Gradle builds the jar again.

To see the Spring Boot version of the jar:

```bash
jar tf java/conformance/dist/libs/formwright-idempotency-conformance.jar | grep 'BOOT-INF/lib/spring-boot-[0-9]'
```

## 6. FW-2 (optional, no gate)

```bash
cd java && ./gradlew :conformance:fw2 --console=plain
```

It prints the time and the memory of one multipart POST of 10 MiB, with and with no key.

## 7. The files for Maven Central

`release-servers.yml` publishes the core and the starter on a `java/v*` tag (see "Releasing" in
`CONTRIBUTING.md`). The plugin `com.vanniktech.maven.publish` makes the files and signs them.
The conformance app is not published.

`./gradlew build` runs `checkPublication` on each library. It fails when the POM or the Gradle
module file gives no version of a dependency, or brings the Spring Boot BOM. A library takes the
BOM only to compile and to test, so an app on each lane of Spring Boot can use it. The test
fixtures (the store suite) are not published.

To see the files with no upload, sign them with a test key:

```bash
export GNUPGHOME="$(mktemp -d)"
gpg --batch --passphrase test --quick-gen-key "Test key" rsa3072 sign 1d
export ORG_GRADLE_PROJECT_signingInMemoryKey="$(gpg --batch --pinentry-mode loopback --passphrase test --export-secret-keys --armor)"
export ORG_GRADLE_PROJECT_signingInMemoryKeyPassword=test
cd java && ./gradlew publishToMavenLocal -Dmaven.repo.local="$PWD/dist/m2" --no-configuration-cache
```

Each library gets its jar, a sources jar, a javadoc jar, the POM and the module file, each with
an `.asc` signature.
