# CI of the PHP packages

The workflow `.github/workflows/idempotency-php.yml` runs the tests of the three Composer packages
and the six PHP conformance apps on each lane of `protocol/support.json`. This file gives the
setup, the services and each command, in CI and on your computer. Run each command from the root
of the repository.

| Package                          | Folder                               | PHP          |
| -------------------------------- | ------------------------------------ | ------------ |
| `formwright/idempotency`         | `php/formwright-idempotency`         | 8.2 or later |
| `formwright/idempotency-laravel` | `php/formwright-idempotency-laravel` | 8.3 or later |
| `formwright/idempotency-symfony` | `php/formwright-idempotency-symfony` | 8.2 or later |

The tests need PHP 8.3 or later, because Pest 4 needs it.

## The lanes

Each lane gives a PHP version, a Laravel major and a Symfony minor. The job of a lane installs the
newest versions that the lane allows.

| Lane       | PHP | Laravel | Symfony | Pest and PHPUnit (resolved) |
| ---------- | --- | ------- | ------- | --------------------------- |
| `newest`   | 8.6 | 13      | 8.2     | Pest 5, PHPUnit 13          |
| `previous` | 8.5 | 12      | 7.4     | Pest 4, PHPUnit 12          |

Three settings pin the versions of a lane:

- `SYMFONY_REQUIRE=<symfony>.*` and the Composer plugin `symfony/flex` keep each Symfony component
  on the Symfony version of the lane. This applies to the three packages, so Laravel also gets the
  Symfony of the lane.
- `composer update --with "laravel/framework:^<laravel>.0"` keeps Laravel on the major of the lane.
  `orchestra/testbench` follows Laravel.
- `php php/lane/check.php <lane>` reads the installs and fails when a version is not the version of
  the lane. Composer and Flex keep an older version silently when a constraint in `composer.json`
  does not allow the version of the lane. The check makes that an error.

Pest 4 does not install on PHP 8.6: its paratest versions stop at PHP 8.5. Pest 3 does not run the
store suite. So the packages require Pest `^4.0 || ^5.0`. Pest 5 needs Symfony 8.1 or later and
PHPUnit 13, so the `previous` lane gets Pest 4.

To add a version, change `protocol/support.json`. The workflow reads its lanes.

## 1. Install the toolchain

The job uses the action `shivammathur/setup-php@v2`:

```yaml
- uses: shivammathur/setup-php@v2
  with:
    php-version: ${{ matrix.php }}
    extensions: intl, pcntl, posix, pdo_sqlite, pdo_pgsql, pdo_mysql, redis
    tools: composer:v2, flex
    coverage: none
```

The store tests fork 50 processes, so they need `pcntl` and `posix`. Symfony FrameworkBundle asks
for `intl`. `flex` installs `symfony/flex` as a global Composer plugin. The packages do not require
Flex, so Flex does not apply recipes in them. It only keeps the Symfony versions of the lane.

The release 6.3.0 of phpredis does not compile on PHP 8.6. If `setup-php` cannot install `redis`,
it writes an error and continues. Then the tests and the apps use Predis, a dev dependency of each
package.

On your computer, use Docker (step 7). Ubuntu 24.04 has PHP 8.3 only.

## 2. Start the services

The store tests need Redis. The Postgres tests and the SQL conformance apps need Postgres 16. With
`FW_IDEM_MYSQL_URL`, the store tests of the core also run on MySQL 8.4. CI sets it.

```bash
docker run -d --name fw-idem-redis -p 6379:6379 redis:7
docker run -d --name fw-idem-postgres -p 5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fw_idem_php postgres:16
docker run -d --name fw-idem-mysql -p 3306:3306 \
  -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=fw_idem mysql:8.4
until docker exec fw-idem-postgres pg_isready -U postgres; do sleep 1; done
until docker exec fw-idem-mysql mysqladmin ping -uroot -proot --silent; do sleep 1; done

export FW_IDEM_REDIS_URL=redis://127.0.0.1:6379
export FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_php
export FW_IDEM_MYSQL_URL=mysql://root:root@127.0.0.1:3306/fw_idem
```

The job has the services `redis`, `postgres` and `mysql` with the same images and ports.

## 3. Install the dependencies on the versions of the lane

The packages are libraries, so git has no `composer.lock`. The Laravel and Symfony packages take
the core from `../formwright-idempotency` (a Composer path repository). For the `newest` lane:

```bash
export SYMFONY_REQUIRE='8.2.*'
composer update --no-interaction --no-progress --working-dir=php/formwright-idempotency
composer update --no-interaction --no-progress --working-dir=php/formwright-idempotency-laravel \
  --with "laravel/framework:^13.0"
composer update --no-interaction --no-progress --working-dir=php/formwright-idempotency-symfony
```

For the `previous` lane, use `SYMFONY_REQUIRE='7.4.*'` and `laravel/framework:^12.0`.

## 4. Check the versions of the lane

```bash
php php/lane/check.php newest
```

It prints the PHP version, `laravel/framework` and each Symfony component of each package. It
fails when one of them is not on the lane.

## 5. Run the unit tests

```bash
(cd php/formwright-idempotency && vendor/bin/pest)
(cd php/formwright-idempotency-laravel && vendor/bin/pest)
(cd php/formwright-idempotency-symfony && vendor/bin/pest)
```

The core tests read the vectors in `protocol/vectors`. With `FW_IDEM_POSTGRES_URL` and
`FW_IDEM_MYSQL_URL`, they also run the store suite on Postgres and MySQL. With the `redis`
extension, the Redis store suite runs on phpredis and on Predis. Each test of Redis uses its own key
prefix and deletes its keys.

## 6. Run the conformance apps

The apps need step 3 for the Laravel and Symfony packages, and the build of the conformance package.
Each app runs `php -S` with 4 workers.

```bash
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
pnpm conformance $(node scripts/support-matrix.mjs servers php)
```

Each app must pass 38 of 38 cases. The Redis and SQL apps run only when `FW_IDEM_REDIS_URL` and
`FW_IDEM_POSTGRES_URL` are set. The SQL apps drop and make the table `idempotency_records` in the
database of `FW_IDEM_POSTGRES_URL`. The Symfony SQL app also drops `doctrine_migration_versions`.

## 7. Run a lane in Docker

`php/lane/docker.sh` runs steps 3 to 6 of one lane in a container, one package after the other:

```bash
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
export FW_IDEM_REDIS_URL=redis://127.0.0.1:6379
export FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_php
sh php/lane/docker.sh newest
sh php/lane/docker.sh previous
sh php/lane/docker.sh newest symfony   # one package: core, laravel or symfony
```

It needs Docker, Composer 2 and Node 24 on the host, and the services of step 2.

- It builds `php/lane/Dockerfile` as the image `fw-idem-php:<php>`. The image is `php:<php>-cli`
  with the extensions of step 1 and git. The `php` images have no git, no libpq, no ICU and no
  phpredis. The Dockerfile copies git, libpq and ICU from `buildpack-deps:trixie`, so the build
  needs no Debian mirror. It compiles `intl`, `mbstring` (with no regex functions, so it needs no
  oniguruma), `pcntl`, `pdo_pgsql` and `pdo_mysql` from the PHP source of the image. It builds
  phpredis from its git repository, so it needs no PECL: the tag 6.3.0 for PHP 8.5, and the commit
  `5ad6e89163fe67b9a9f17a5c9211b0e32b312c4d` of the develop branch for PHP 8.6.
- `ruby:4.0` is built on `buildpack-deps:trixie`, so it has the same files. If Docker Hub refuses
  `buildpack-deps:trixie` (for example with 429 Too Many Requests), set `TOOLS=ruby:4.0`.
- The container runs `php/lane/steps.sh` on the network of the host, so the apps reach Redis and
  Postgres at `127.0.0.1`. It mounts the repository at the same path, the Composer cache, and the
  `composer` and `node` programs of the host. It installs `symfony/flex` as a global plugin in the
  container. It passes `HTTPS_PROXY`, `NO_PROXY` and `SSL_CERT_FILE`, so Composer and git work
  behind a proxy.
- For each package, it removes `vendor/`, runs `composer update` with the pins of the lane, the
  check, Pest and the conformance apps of the package. Then it removes `vendor/` again, so a lane
  needs the disk of one `vendor/` folder only. Set `KEEP_VENDOR=1` to keep it.
- When Composer cannot download a zip, it clones each package with git. Then one `vendor/` folder
  is about 7 GB, nearly all of it git history. The script removes each `.git` folder in `vendor/`
  after the install. The CI job does not need this: it downloads zips.

## 8. Remove the services

```bash
docker rm -f fw-idem-redis fw-idem-postgres fw-idem-mysql
```
