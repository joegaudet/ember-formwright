# Conformance apps

Each JSON file in this folder is one conformance app. A middleware adds its own file and edits
no other file. `pnpm conformance` reads each `*.json` file, starts the app one time for each
profile, and runs the suite over HTTP.

| Field      | Meaning                                                                                       |
| ---------- | --------------------------------------------------------------------------------------------- |
| `name`     | The name in the output and for `--server`.                                                    |
| `url`      | The base URL of the app, for example `http://127.0.0.1:4301`.                                 |
| `start`    | The shell command that starts the app. It runs in `cwd`.                                      |
| `cwd`      | The folder of the command, relative to the repository root. The default is the root.          |
| `env`      | More environment variables for `start`.                                                       |
| `requires` | Variables that must be set, for example `FW_IDEM_REDIS_URL`. Without one, the app is skipped. |
| `timeout`  | Seconds to wait for `GET /_conformance/health`. The default is 60.                            |
| `profiles` | The profiles to run. The default is `["default", "custom"]`.                                  |

The runner sets `FW_IDEM_PROFILE` to `default` or `custom`. The app sets the options of the
middleware from it. The Idempotency Protocol page (FR-10) gives the options of each profile, the
routes and the `X-Respond-*` headers.

## Ports

| Language   | Ports                                                                      |
| ---------- | -------------------------------------------------------------------------- |
| TypeScript | 4301 Hono, 4302 Next.js, 4303 Express, 4304 Koa, 4305 Fastify, 4306 NestJS |
| Ruby       | 4311 Rails, 4312 Rack                                                      |
| Python     | 4321 Django, 4322 FastAPI, 4323 Flask                                      |
| PHP        | 4331 Laravel, 4332 Symfony                                                 |
| Java       | 4341 Spring Boot                                                           |
| C#         | 4351 ASP.NET Core                                                          |
| Go         | 4361 net/http, 4362 Gin, 4363 Echo                                         |

An app with a Redis store adds 100 to its port, and an app with a SQL store adds 200. For example,
the Hono app is 4401 with Redis and 4501 with SQL. Such an entry lists its URL variable in
`requires`, so the runner skips it when the variable is not set.

| Variable               | Example                                               |
| ---------------------- | ----------------------------------------------------- |
| `FW_IDEM_REDIS_URL`    | `redis://127.0.0.1:6379`                              |
| `FW_IDEM_POSTGRES_URL` | `postgres://postgres:postgres@127.0.0.1:5432/fw_idem` |
| `FW_IDEM_MYSQL_URL`    | `mysql://root:root@127.0.0.1:3306/fw_idem`            |
