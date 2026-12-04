# CI of formwright-idempotency

These are the commands for Ubuntu 24.04 (the GitHub Actions runner `ubuntu-latest`). Run them
from the root of the repository, in the order below.

## 1. Install uv

uv installs Python 3.13 from `.python-version` and the dependencies from `uv.lock`.

```bash
curl -LsSf https://astral.sh/uv/0.11.32/install.sh | sh
echo "$HOME/.local/bin" >> "$GITHUB_PATH"
export PATH="$HOME/.local/bin:$PATH"
```

The action `astral-sh/setup-uv` with `version: "0.11.32"` does the same.

## 2. Start Redis and PostgreSQL

```bash
docker run -d --name fw-idem-redis -p 6379:6379 redis:7
docker run -d --name fw-idem-postgres -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
until docker exec fw-idem-redis redis-cli ping; do sleep 1; done
until docker exec fw-idem-postgres pg_isready -U postgres; do sleep 1; done
docker exec fw-idem-postgres psql -U postgres -c "CREATE DATABASE fw_idem_python"
export FW_IDEM_REDIS_URL=redis://127.0.0.1:6379
export FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_python
```

Service containers of the job (`services: redis, postgres`) can replace the `docker run` lines.
The tests make their own PostgreSQL schema and their own Redis key prefix, and delete them at
the end.

## 3. Install the dependencies and run the checks

```bash
cd python/formwright-idempotency
uv sync --frozen
uv run --frozen ruff check
uv run --frozen ruff format --check
uv run --frozen mypy
uv run --frozen pytest
cd ../..
```

With the two variables of step 2, `pytest` also runs the Redis and PostgreSQL tests. Without
them, it runs the memory and SQLite tests only.

To also test the oldest Python, add this step. It uses its own environment:

```bash
cd python/formwright-idempotency
UV_PROJECT_ENVIRONMENT=.venv-3.10 uv run --frozen --python 3.10 pytest
cd ../..
```

## 4. Run the conformance suite

The conformance runner needs Node 24 and pnpm, as the other CI jobs install them.

```bash
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
pnpm conformance --server django --server fastapi --server flask
pnpm conformance --server fastapi-redis --server django-sql
```

Each app starts with `uv run --frozen` in `python/formwright-idempotency`, so step 3 must come
first. `django-sql` uses the database `fw_idem_python` on the server of `FW_IDEM_POSTGRES_URL`,
and makes it when it is missing. `fastapi-redis` uses a key prefix of its own, and deletes its
keys when it stops.

## The format check of the repository

`pnpm format:check` and `pnpm lint` read each file under the root, also
`python/formwright-idempotency/.venv`. Run them before step 3, or in another job. Else add
`python/*/.venv/` to `.prettierignore` and to the `ignores` of `eslint.config.js`.
