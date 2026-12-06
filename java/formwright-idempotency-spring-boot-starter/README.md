# formwright-idempotency-spring-boot-starter

The Formwright idempotency middleware for Spring Boot. It makes a retry of a `POST` or a `PATCH`
safe: the handler runs one time, and each retry with the same `Idempotency-Key` gets the saved
response. The starter follows the IETF Idempotency-Key draft (revision 09) and version 1 of the
Idempotency Protocol of Formwright. The Formwright form sends the key for each save.

The starter adds two servlet filters, an `@Idempotent` annotation, an event hook and three stores:
memory, Redis and JDBC. It works with Spring Boot 4 and Spring Boot 3, with Spring MVC on a servlet
container.

## Install

The starter needs Java 21 or later. CI tests it on Spring Boot 4.2 with Java 25, and on Spring
Boot 3.5 with Java 21.

Gradle:

```kotlin
dependencies {
    implementation("com.joegaudet.formwright:formwright-idempotency-spring-boot-starter:0.1.0")
}
```

Maven:

```xml
<dependency>
  <groupId>com.joegaudet.formwright</groupId>
  <artifactId>formwright-idempotency-spring-boot-starter</artifactId>
  <version>0.1.0</version>
</dependency>
```

The starter configures itself. With no properties, it protects each `POST` and `PATCH` that has
a key, and it keeps the records in memory.

## Set up

This is the setup of the conformance app (`java/conformance`). Put the options in
`application.yml`:

```yaml
formwright:
  idempotency:
    store: memory # or redis, or jdbc
    required: /required # a list of paths, or true, or false
```

The default scope is the user of Spring Security. The conformance app reads the user from the
`X-User` header instead, so it declares a scope bean:

```java
@SpringBootApplication
public class ConformanceApplication {

  @Bean
  IdempotencyScopeResolver idempotencyScopeResolver() {
    return request -> request.getHeader("X-User");
  }

  @Bean
  IdempotencyEventListener idempotencyEventListener() {
    return event -> { };
  }
}
```

Mark a handler as required with `@Idempotent`. A request to it with no key gets a 400
`missing-key` problem. Put the annotation on a method, or on a controller for each of its methods.

```java
@RestController
class PaymentsController {

  @PostMapping("/payments")
  @Idempotent
  Payment pay(@RequestBody PaymentRequest request) {
    return payments.charge(request);
  }
}
```

## Options

Set each option with a `formwright.idempotency.*` property. The defaults are the defaults of the
protocol.

| Property             | Default               | What it does                                                                            |
| -------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| `enabled`            | `true`                | Turns the middleware on or off.                                                         |
| `store`              | `memory`              | The store: `memory`, `redis` or `jdbc`. A bean of type `IdempotencyStore` wins over it. |
| `methods`            | `POST,PATCH`          | The methods to protect.                                                                 |
| `required`           | `false`               | `true` refuses each request with no key. A list of paths refuses those paths only.      |
| `ttl`                | `24h`                 | How long a completed record stays.                                                      |
| `lock-timeout`       | `60s`                 | How long an in-flight record stays when its request does not finish.                    |
| `save-server-errors` | `false`               | Saves a 5xx response too. A 408, a 425 and a 429 always release the key.                |
| `max-body-bytes`     | `10MB`                | A bigger request body passes with no protection, and a `too-large` event.               |
| `max-response-bytes` | `1MB`                 | A bigger response is replayed with its status and headers, and an empty body.           |
| `save-headers`       | (none)                | More response headers to keep. The starter never keeps `Set-Cookie`.                    |
| `redis.prefix`       | `idempotency:`        | The text before each Redis key.                                                         |
| `jdbc.table`         | `idempotency_records` | The table of the JDBC store.                                                            |

The sizes use the Spring `DataSize` format (`2048B`, `1KB`, `10MB`). The times use the Spring
`Duration` format (`2000ms`, `60s`, `24h`).

### Beans

Declare a bean of one of these types to change the behaviour:

- `IdempotencyScopeResolver`: gives the user of a request. The default is the name of the Spring
  Security principal, then `HttpServletRequest.getUserPrincipal()`. With no user, the scope is
  the SHA-256 of the `Authorization` header, else `anonymous`.
- `IdempotencyEventListener`: gets each event (`claimed`, `saved`, `released`, `replayed`,
  `in-progress`, `key-reused`, `missing-key`, `invalid-key`, `too-large` and `anonymous-scope`).
  Each listener bean gets each event. With no listener bean, `Slf4jIdempotencyEventListener` writes
  one debug line for each event to the logger `com.joegaudet.formwright.idempotency`. It writes
  `too-large` and `anonymous-scope` at warn. It reports `anonymous-scope` one time.
- `IdempotencyStore`: your own store.

This listener counts each event in Micrometer:

```java
@Bean
IdempotencyEventListener idempotencyMetrics(MeterRegistry registry) {
  return event -> registry.counter("idempotency.events", "type", event.type().id()).increment();
}
```

## Stores

### Memory

The default. A process keeps its own records, so use it for tests and for an app with one
process.

### Redis

Add `spring-boot-starter-data-redis` and set the store:

```yaml
spring:
  data:
    redis:
      url: redis://127.0.0.1:6379
formwright:
  idempotency:
    store: redis
```

The store uses the `StringRedisTemplate` of the app. Each record is one key,
`idempotency:<store key>`, with a JSON value. The stores of the other Formwright languages use the
same JSON, so a Java service and a service in another language can share one Redis. A claim is
`SET key value NX PX lockTimeout`. A Lua script checks the token before it saves or releases a
record. Redis deletes a record when it expires.

### JDBC

Add `spring-boot-starter-jdbc` and set the store:

```yaml
formwright:
  idempotency:
    store: jdbc
```

The store uses the `JdbcTemplate` of the app. It works with PostgreSQL and SQLite. A claim is one
`INSERT ... ON CONFLICT DO UPDATE ... WHERE expires_at < now`, so two servers cannot claim one key.

The starter has the table in two forms. Use one of them:

- Flyway: add the folder of your database to `spring.flyway.locations`. The file is a repeatable
  migration (`R__formwright_idempotency_records.sql`), so it does not use a version number of the
  app.

  ```yaml
  spring:
    flyway:
      locations: classpath:db/migration,classpath:db/formwright/flyway/postgresql
  ```

  The folders are `db/formwright/flyway/postgresql` and `db/formwright/flyway/sqlite`. You can
  also copy the file into your own migrations, with your next version number.

- Liquibase: include the changelog in your master changelog.

  ```yaml
  databaseChangeLog:
    - include:
        file: classpath:db/formwright/liquibase/idempotency-records.xml
  ```

An expired record stays in the table until a claim of the same key replaces it. Call
`JdbcStore.deleteExpired()` from a scheduled job to remove the expired records:

```java
@Scheduled(fixedDelayString = "PT1H")
void deleteExpiredIdempotencyRecords() {
  jdbcStore.deleteExpired();
}
```

## How it works

The starter adds two filters:

1. `IdempotencyBodyFilter` runs first. It wraps a request with a valid key in a
   `CachedBodyRequest`. The wrapper reads the body one time and gives the same bytes to the engine
   and to the app. A servlet container gives the body one time only, and it reads form parameters
   and multipart parts from that same stream. So the wrapper also gives `getParameter()` and
   `getParts()` from the saved bytes, with the multipart limits of the app.
2. `IdempotencyFilter` runs after Spring Security, so the scope has the user. It runs the engine,
   then the handler. It keeps the response body in a buffer and saves the record before the client
   gets the response. A response over `max-response-bytes` goes to the client at once.

The filter also finishes a record for an async handler (`Callable`, `DeferredResult`) and for an
error page after `sendError` (for example a `ResponseStatusException`). A thrown exception
releases the key.

A body with a key is in memory while the request runs. A body of 10 MiB uses about 10 MiB more
heap than the same request with no key, and the container does not write its parts to disk.
Set `max-body-bytes` lower when the app takes large uploads.
