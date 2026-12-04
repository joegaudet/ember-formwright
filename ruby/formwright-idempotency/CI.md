# CI of formwright-idempotency

The gem has its own toolchain: Ruby 3.3 and Bundler 4.0.18 (the version in `Gemfile.lock`). The
specs need Redis and PostgreSQL for the stores. The conformance apps also need Node 24 and pnpm.
This file gives the commands. It does not change `.github/workflows/`.

## 1. The static job needs Ruby now

The static job of `.github/workflows/ci.yml` runs `pnpm conformance` with no `--server`. That
command starts each entry of `packages/idempotency-conformance/servers.d/`, and the `rails` and
`rack` entries need the gems of this folder. Add this step before `pnpm conformance`:

```yaml
- uses: ruby/setup-ruby@v1
  with:
    ruby-version: '3.3'
    bundler-cache: true
    working-directory: ruby/formwright-idempotency
```

The `rails-redis` and `rails-sql` entries need `FW_IDEM_REDIS_URL` and `FW_IDEM_POSTGRES_URL`.
The static job does not set them, so the runner skips the two entries there.

## 2. A job for the gem

This job runs the specs with Redis and PostgreSQL, then the four conformance apps:

```yaml
ruby:
  name: ruby (formwright-idempotency)
  runs-on: ubuntu-24.04
  services:
    redis:
      image: redis:7
      ports: ['6379:6379']
      options: >-
        --health-cmd "redis-cli ping" --health-interval 5s --health-timeout 3s --health-retries 10
    postgres:
      image: postgres:16
      env:
        POSTGRES_PASSWORD: postgres
        POSTGRES_DB: fw_idem_ruby
      ports: ['5432:5432']
      options: >-
        --health-cmd pg_isready --health-interval 5s --health-timeout 3s --health-retries 10
  env:
    FW_IDEM_REDIS_URL: redis://127.0.0.1:6379
    FW_IDEM_POSTGRES_URL: postgres://postgres:postgres@127.0.0.1:5432/fw_idem_ruby
  steps:
    - uses: actions/checkout@v7
    - uses: ruby/setup-ruby@v1
      with:
        ruby-version: '3.3'
        bundler-cache: true
        working-directory: ruby/formwright-idempotency
    - run: bundle exec rspec
      working-directory: ruby/formwright-idempotency
    - uses: pnpm/action-setup@v6
    - uses: actions/setup-node@v7
      with:
        node-version: 24
        cache: pnpm
    - run: pnpm install --frozen-lockfile
    - run: pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
    - run: pnpm conformance --server rails --server rack --server rails-redis --server rails-sql
```

## 3. The same steps on an Ubuntu 24.04 computer

Install the build tools. Ubuntu 24.04 has Ruby 3.2 only, so build Ruby 3.3 with ruby-build:

```bash
sudo apt-get update
sudo apt-get install -y build-essential git curl libssl-dev libyaml-dev libffi-dev zlib1g-dev libreadline-dev
git clone https://github.com/rbenv/ruby-build.git "$HOME/ruby-build"
sudo PREFIX=/usr/local "$HOME/ruby-build/install.sh"
ruby-build 3.3.6 "$HOME/.rubies/ruby-3.3.6"
export PATH="$HOME/.rubies/ruby-3.3.6/bin:$PATH"
gem install bundler -v 4.0.18
```

Install the gems and run the specs. With no service, the specs of RedisStore and PostgreSQL do
not run:

```bash
cd ruby/formwright-idempotency
bundle install
bundle exec rspec
```

Start Redis and PostgreSQL in Docker, then run each spec:

```bash
sudo apt-get install -y docker.io
sudo docker run -d --name fw-idem-redis -p 6379:6379 redis:7
sudo docker run -d --name fw-idem-postgres -p 5432:5432 \
  -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fw_idem_ruby postgres:16
until sudo docker exec fw-idem-postgres pg_isready -U postgres; do sleep 1; done
export FW_IDEM_REDIS_URL=redis://127.0.0.1:6379
export FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_ruby
bundle exec rspec
```

Install Node 24 and pnpm, then run the conformance apps from the root of the repository:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
sudo corepack enable
cd ../..
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
pnpm conformance --server rails
pnpm conformance --server rack
pnpm conformance --server rails-redis
pnpm conformance --server rails-sql
```

Each app must pass 38 of 38 cases. To measure NFR-1 (the time that the middleware adds), add
`--bench`. The limit is 2 ms for the memory store and 5 ms for Redis and SQL:

```bash
pnpm conformance --bench --server rails
pnpm conformance --bench --server rack
pnpm conformance --bench --bench-limit 5 --server rails-redis
pnpm conformance --bench --bench-limit 5 --server rails-sql
```

## 4. FW-2: a 10 MiB upload

`bench/fw2.rb` sends a 10 MiB multipart/form-data POST to the Rails and the Rack apps, with a key
and with no key. Run it in `ruby/formwright-idempotency`:

```bash
bundle exec ruby bench/fw2.rb 20
bundle exec ruby bench/fw2.rb --in-process 20
```

The first form uses Puma and reads the peak memory of each server. The second form calls the
apps in one process and counts the bytes that Ruby allocates. A shared computer changes the
times of the first form much, so use the second form to compare.
