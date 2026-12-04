# CI of the PHP packages

These commands run the tests of the three Composer packages and of the PHP conformance apps. They
work on Ubuntu 24.04 (GitHub Actions `ubuntu-latest`). Run each command from the root of the
repository.

| Package                          | Folder                               | PHP          |
| -------------------------------- | ------------------------------------ | ------------ |
| `formwright/idempotency`         | `php/formwright-idempotency`         | 8.2 or later |
| `formwright/idempotency-laravel` | `php/formwright-idempotency-laravel` | 8.3 or later |
| `formwright/idempotency-symfony` | `php/formwright-idempotency-symfony` | 8.2 or later |

## 1. Install the toolchain

Install PHP 8.3 and its extensions from Ubuntu 24.04. The CLI package has `pcntl` and `posix`: the
store tests fork 50 processes.

```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends \
  php8.3-cli php8.3-curl php8.3-mbstring php8.3-xml php8.3-zip \
  php8.3-sqlite3 php8.3-pgsql php8.3-mysql php8.3-redis unzip
php -v
php -m | grep -E '^(pcntl|posix|pdo_sqlite|pdo_pgsql|redis)$'
```

The runner has Composer 2. If `composer --version` fails, install it:

```bash
curl -sS https://getcomposer.org/installer -o /tmp/composer-setup.php
sudo php /tmp/composer-setup.php --install-dir=/usr/local/bin --filename=composer
```

With the action `shivammathur/setup-php@v2`, use these inputs in place of the apt commands:

```yaml
- uses: shivammathur/setup-php@v2
  with:
    php-version: '8.3'
    extensions: pcntl, posix, pdo_sqlite, pdo_pgsql, pdo_mysql, redis
    tools: composer:v2
    coverage: none
```

## 2. Start the services

The store tests need Redis. The Postgres tests and the SQL conformance apps need Postgres 16. MySQL
is optional: with `FW_IDEM_MYSQL_URL`, the store tests also run on MySQL.

```bash
docker run -d --name fw-idem-redis -p 6379:6379 redis:7
docker run -d --name fw-idem-postgres -p 5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fw_idem postgres:16
docker run -d --name fw-idem-mysql -p 3306:3306 \
  -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=fw_idem mysql:8.4
until docker exec fw-idem-postgres pg_isready -U postgres; do sleep 1; done
until docker exec fw-idem-mysql mysqladmin ping -uroot -proot --silent; do sleep 1; done

export FW_IDEM_REDIS_URL=redis://127.0.0.1:6379
export FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem
export FW_IDEM_MYSQL_URL=mysql://root:root@127.0.0.1:3306/fw_idem
```

Services of the job (`services:` in `ci.yml`) with the same images and ports also work.

## 3. Install the dependencies

The packages are libraries, so git has no `composer.lock`. The Laravel and Symfony packages take the
core from `../formwright-idempotency` (a Composer path repository).

```bash
composer install --no-interaction --no-progress --working-dir=php/formwright-idempotency
composer install --no-interaction --no-progress --working-dir=php/formwright-idempotency-laravel
composer install --no-interaction --no-progress --working-dir=php/formwright-idempotency-symfony
```

## 4. Run the unit tests

```bash
(cd php/formwright-idempotency && vendor/bin/pest)
(cd php/formwright-idempotency-laravel && vendor/bin/pest)
(cd php/formwright-idempotency-symfony && vendor/bin/pest)
```

The core tests read the vectors in `protocol/vectors`. With `FW_IDEM_POSTGRES_URL` and
`FW_IDEM_MYSQL_URL`, they also run the store suite on Postgres and MySQL. Each test of Redis uses
its own key prefix and deletes its keys.

## 5. Run the conformance apps

The apps need step 3 for the Laravel and Symfony packages, and the build of the conformance package
(`pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance
build`). Each app runs `php -S` with 4 workers.

```bash
pnpm conformance --server laravel --server symfony
pnpm conformance --server laravel-redis --server symfony-redis
pnpm conformance --server laravel-sql --server symfony-sql
```

The Redis and SQL apps run only when `FW_IDEM_REDIS_URL` and `FW_IDEM_POSTGRES_URL` are set. The SQL
apps drop and make the table `idempotency_records` in the database of `FW_IDEM_POSTGRES_URL`. The
Symfony SQL app also drops `doctrine_migration_versions`.

`pnpm conformance` with no `--server` runs each entry in `servers.d`. Then the job also needs steps
1 and 3, else the PHP apps do not start.

## 6. Remove the services

```bash
docker rm -f fw-idem-redis fw-idem-postgres fw-idem-mysql
```
