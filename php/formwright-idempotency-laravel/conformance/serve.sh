#!/bin/sh
# Starts the Laravel conformance app (packages/idempotency-conformance/servers.d/laravel*.json).
#
#   PORT=4331 FW_IDEM_STORE=sqlite FW_IDEM_PROFILE=default sh conformance/serve.sh
#
# FW_IDEM_STORE is sqlite (the default), redis (FW_IDEM_REDIS_URL) or postgres
# (FW_IDEM_POSTGRES_URL). `php -S` forks 4 workers, so the app takes concurrent requests, and
# the store and the counts are in files or services that each worker shares.
set -eu
cd "$(dirname "$0")/.."
php conformance/setup.php
PHP_CLI_SERVER_WORKERS="${PHP_CLI_SERVER_WORKERS:-4}" exec php \
  -d opcache.enable_cli=1 \
  -d post_max_size=64M \
  -d upload_max_filesize=64M \
  -S "127.0.0.1:${PORT:-4331}" conformance/public/index.php
