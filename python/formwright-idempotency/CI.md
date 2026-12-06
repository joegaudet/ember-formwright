# CI of formwright-idempotency

These are the commands for Ubuntu 24.04 (the GitHub Actions runner `ubuntu-latest`). The
workflow `.github/workflows/idempotency-python.yml` runs them. Run them from the root of the
repository, in the order below.

## The lanes

`protocol/support.json` gives two lanes, and the workflow reads that file. Run each step below
one time on each lane.

| Lane       | Python | Django | FastAPI | Flask |
| ---------- | ------ | ------ | ------- | ----- |
| `newest`   | 3.14   | 6.1    | 0.165   | 3.1   |
| `previous` | 3.13   | 5.2    | 0.115   | 2.3   |

FastAPI has no major above 0. So its previous lane is the oldest FastAPI of `pyproject.toml`.

`uv.lock` gives the newest versions. For a lane, `uv pip install` replaces the three frameworks
with the versions of the lane. It also changes a dependency of a framework when that framework
needs it. For example, FastAPI 0.115 gets an older Starlette. A lockfile for each lane is not
necessary, because the frameworks are the only difference between the lanes.

## 1. Install uv and set the lane

```bash
curl -LsSf https://astral.sh/uv/0.11.32/install.sh | sh
echo "$HOME/.local/bin" >> "$GITHUB_PATH"
export PATH="$HOME/.local/bin:$PATH"
export UV_PYTHON=3.14   # the previous lane: UV_PYTHON=3.13
export UV_NO_SYNC=1
```

The action `astral-sh/setup-uv` with `version: "0.11.32"` installs uv too.

- `UV_PYTHON` gives the Python of the lane. uv downloads that Python when it is missing.
  `uv python install 3.14` does the same.
- `UV_NO_SYNC=1` tells `uv run` not to sync `.venv` with `uv.lock`. Without it, the first
  `uv run` puts back the versions of `uv.lock`. The conformance apps start with
  `uv run --frozen`, so they need this variable too.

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

The workflow uses service containers (`services: redis, postgres`) instead of the `docker run`
lines. `POSTGRES_DB: fw_idem_python` makes the database. The tests make their own PostgreSQL
schema and their own Redis key prefix, and delete them at the end.

## 3. Install the dependencies of the lane

```bash
cd python/formwright-idempotency
uv sync --frozen
uv pip install "django~=6.1.0" "fastapi~=0.165.0" "flask~=3.1.0"
# The previous lane: uv pip install "django~=5.2.0" "fastapi~=0.115.0" "flask~=2.3.0"
uv pip check
uv run python -c "import millwork_fastapi"
cd ../..
```

`uv sync` also installs millwork-fastapi, a dependency of the tests only. It is not on PyPI yet,
so uv gets it from GitHub with Git, at the commit of `uv.lock`. The import checks it with the
FastAPI of the lane. `tests/test_asgi_millwork.py` needs it.

## 4. Run the checks

```bash
cd python/formwright-idempotency
uv run ruff check
uv run ruff format --check
uv run mypy
uv run pytest
cd ../..
```

The four checks run on both lanes. mypy reads the types of the installed FastAPI, Starlette and
Flask, so it checks the code against the versions of the lane. With the two variables of
step 2, `pytest` also runs the Redis and PostgreSQL tests. Without them, it runs the memory and
SQLite tests only. `tests/test_asgi_millwork.py` runs a JSON:API app of millwork-fastapi behind
the ASGI middleware, on SQLite and, with `FW_IDEM_POSTGRES_URL`, on PostgreSQL.

## 5. Run the conformance suite

The conformance runner needs Node 24 and pnpm, as the other CI jobs install them.

```bash
pnpm install --frozen-lockfile
pnpm --filter @ember-formwright/idempotency --filter @ember-formwright/idempotency-conformance build
pnpm conformance $(node scripts/support-matrix.mjs servers python)
```

The `servers` of the `python` block of `protocol/support.json` give the apps: `django` (4321),
`fastapi` (4322), `flask` (4323), `fastapi-redis` (4422), `django-sql` (4521) and `fastapi-sql`
(4522). Each app must pass 38 of 38 cases.

Each app starts with `uv run --frozen` in `python/formwright-idempotency`. So step 3 must come
first, and `UV_NO_SYNC=1` must be set. `django-sql` and `fastapi-sql` use the database
`fw_idem_python` on the server of `FW_IDEM_POSTGRES_URL`, and make it when it is missing.
`fastapi-sql` uses `AsyncSQLAlchemyStore` with a table of its own, and drops the table when it
stops. `fastapi-redis` uses a key prefix of its own, and deletes its keys when it stops.

## 6. Check the versions of the lane

The last step of the workflow reads the versions of Python, Django, FastAPI and Flask in
`.venv`. It compares them with the lane, and fails when one is different. A sync of `.venv`
during a step gives the versions of `uv.lock` again, and this step finds it.

## The oldest Python

The package needs Python 3.10 or later. CI does not test Python 3.10. To test it on your
computer, use an environment of its own and the versions of `uv.lock`:

```bash
cd python/formwright-idempotency
UV_PROJECT_ENVIRONMENT=.venv-3.10 uv run --frozen --python 3.10 pytest
cd ../..
```

Do not set `UV_PYTHON` or `UV_NO_SYNC` for this command. millwork-fastapi needs Python 3.11, so
uv does not install it on Python 3.10, and `tests/conftest.py` leaves out
`tests/test_asgi_millwork.py`.

## The format check of the repository

`.prettierignore` and the `ignores` of `eslint.config.js` skip `python/*/.venv*/` and the caches.
So `pnpm format:check` and `pnpm lint` can run after step 3.
