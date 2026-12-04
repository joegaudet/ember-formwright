#!/bin/sh
# Runs one lane of protocol/support.json in Docker, with the commands of the CI job
# (.github/workflows/idempotency-php.yml). php/CI.md tells what it needs.
#
#   sh php/lane/docker.sh newest|previous [core] [laravel] [symfony]
#
# It builds the image of php/lane/Dockerfile for the PHP of the lane, then runs
# php/lane/steps.sh in a container on the network of the host, so the apps reach Redis and
# PostgreSQL at 127.0.0.1. The container uses the Composer, the Node and the Composer cache of the
# host. Set TOOLS to use an image other than buildpack-deps:trixie for git and libpq.
set -eu

lane="${1:-}"
case "$lane" in
  newest | previous) shift ;;
  *)
    echo "Usage: sh php/lane/docker.sh newest|previous [core] [laravel] [symfony]" >&2
    exit 2
    ;;
esac
root="$(cd "$(dirname "$0")/../.." && pwd)"
php="$(node -p "require('$root/protocol/support.json').languages.php.lanes.$lane.php")"

# The release 6.3.0 of phpredis does not compile on PHP 8.6. This commit of its develop branch
# does.
case "$php" in
  8.6) phpredis=5ad6e89163fe67b9a9f17a5c9211b0e32b312c4d ;;
  *) phpredis=6.3.0 ;;
esac
image="fw-idem-php:$php"
docker build --quiet --build-arg PHP="$php" --build-arg PHPREDIS="$phpredis" \
  --build-arg TOOLS="${TOOLS:-buildpack-deps:trixie}" -t "$image" "$root/php/lane" >/dev/null

cache="${COMPOSER_CACHE_DIR:-$(composer config --global cache-dir 2>/dev/null)}"
mkdir -p "$cache"
exec docker run --rm --init --network host --user "$(id -u):$(id -g)" \
  -v "$root:$root" -w "$root" \
  -v "$(command -v composer):/usr/local/bin/composer:ro" \
  -v "$(node -p process.execPath):/usr/local/bin/node:ro" \
  -v "$cache:/tmp/composer-cache" -e COMPOSER_CACHE_DIR=/tmp/composer-cache \
  -e COMPOSER_HOME=/tmp/composer -e HOME=/tmp \
  -e FW_IDEM_REDIS_URL -e FW_IDEM_POSTGRES_URL -e FW_IDEM_MYSQL_URL -e KEEP_VENDOR \
  -e HTTPS_PROXY -e https_proxy -e NO_PROXY -e no_proxy \
  ${SSL_CERT_FILE:+-v "$SSL_CERT_FILE:$SSL_CERT_FILE:ro" -e SSL_CERT_FILE -e GIT_SSL_CAINFO="$SSL_CERT_FILE"} \
  "$image" sh php/lane/steps.sh "$lane" "$@"
