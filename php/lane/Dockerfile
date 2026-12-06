# The PHP of one lane of protocol/support.json, with the extensions and the tools of the CI job
# (.github/workflows/idempotency-php.yml). php/CI.md tells how to use it.
#
#   docker build --build-arg PHP=8.6 -t fw-idem-php:8.6 php/lane
#
# The php images have no git, no libpq, no ICU and no phpredis. This file copies git, libpq and
# ICU from buildpack-deps:trixie, which is Debian trixie as the php images are, so the build
# needs no Debian mirror. It builds phpredis from its git repository, so it needs no PECL.
# PHPREDIS is a tag or a commit: the release 6.3.0 does not compile on PHP 8.6, so
# php/lane/docker.sh gives a commit of the develop branch for PHP 8.6. Composer is not in the
# image: php/lane/docker.sh mounts the Composer of the host.
ARG PHP=8.6
ARG TOOLS=buildpack-deps:trixie
ARG PHPREDIS=6.3.0

FROM ${TOOLS} AS tools

FROM php:${PHP}-cli
ARG PHPREDIS
COPY --from=tools /usr/bin/git /usr/bin/git
COPY --from=tools /usr/lib/git-core /usr/lib/git-core
COPY --from=tools /usr/share/git-core /usr/share/git-core
COPY --from=tools /usr/include/postgresql /usr/include/postgresql
COPY --from=tools /usr/include/unicode /usr/include/unicode
COPY --from=tools /usr/lib/x86_64-linux-gnu/pkgconfig/icu-*.pc /usr/lib/x86_64-linux-gnu/pkgconfig/
COPY --from=tools \
  /usr/lib/x86_64-linux-gnu/libpq.so* \
  /usr/lib/x86_64-linux-gnu/libicu*.so* \
  /usr/lib/x86_64-linux-gnu/libcurl-gnutls.so.4* \
  /usr/lib/x86_64-linux-gnu/libngtcp2.so.16* \
  /usr/lib/x86_64-linux-gnu/libngtcp2_crypto_gnutls.so.8* \
  /usr/lib/x86_64-linux-gnu/
ADD https://github.com/phpredis/phpredis.git#${PHPREDIS} /usr/src/phpredis
# The store tests fork processes (pcntl). Laravel needs mbstring; with no regex functions, it
# needs no oniguruma. Symfony FrameworkBundle asks for intl. pdo_mysql uses mysqlnd, which PHP
# bundles, so it needs no library.
RUN docker-php-ext-configure mbstring --disable-mbregex \
  && PGSQL_CFLAGS=-I/usr/include/postgresql PGSQL_LIBS=-lpq \
    docker-php-ext-install -j"$(nproc)" intl mbstring pcntl pdo_pgsql pdo_mysql /usr/src/phpredis \
  && git --version \
  && php -m
