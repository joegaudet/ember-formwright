# Formwright.Idempotency.EntityFrameworkCore

An EF Core store for `Formwright.Idempotency`. It keeps the
records in the table `idempotency_records` of your SQL database. Use it when more than one
process of your app serves requests.

The package targets .NET 11 (`net11.0`, EF Core 11) and .NET 10 (`net10.0`, EF Core 10). The tests
run it on PostgreSQL (Npgsql) and SQLite. CI runs the tests and the conformance suite on each
target framework.

## Install

```sh
dotnet add package Formwright.Idempotency
dotnet add package Formwright.Idempotency.EntityFrameworkCore
dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL
```

Use the EF Core provider of your database in place of Npgsql.

## Set up the store

This is the code of the conformance app (`dotnet/conformance/`), with the store `sql`. The
conformance app takes the user from the `X-User` header. In your app, remove the `Scope` line.

```csharp
using Formwright.Idempotency;
using Formwright.Idempotency.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

var connection = builder.Configuration.GetConnectionString("Idempotency");
builder.Services.AddPooledDbContextFactory<IdempotencyDbContext>(options => options.UseNpgsql(connection));
builder.Services.AddEntityFrameworkIdempotencyStore<IdempotencyDbContext>();
builder.Services.AddIdempotency(options =>
{
    options.Scope = context => context.Request.Headers["X-User"].FirstOrDefault();
    options.Required = new[] { "/required" };
});

var app = builder.Build();

var factory = app.Services.GetRequiredService<IDbContextFactory<IdempotencyDbContext>>();
await using (var db = await factory.CreateDbContextAsync())
{
    await db.Database.MigrateAsync();
}

app.UseIdempotency();
```

`AddEntityFrameworkIdempotencyStore<TContext>` needs an `IDbContextFactory<TContext>`. Call
`AddDbContextFactory` or `AddPooledDbContextFactory` first. The store makes a short-lived
context for each call.

## The migration

The package has the migration `CreateIdempotencyRecords` for `IdempotencyDbContext`. Apply it
with `MigrateAsync`, as in the example, or with `dotnet ef database update`.

To keep the records in your own context, add the table to its model, then add a migration:

```csharp
protected override void OnModelCreating(ModelBuilder modelBuilder)
{
    modelBuilder.AddIdempotencyRecords();
}
```

```sh
dotnet ef migrations add AddIdempotencyRecords
```

Then register the store with your context: `AddEntityFrameworkIdempotencyStore<ShopContext>()`.

## The table

| Column        | Type            | Description                                                 |
| ------------- | --------------- | ----------------------------------------------------------- |
| `store_key`   | `char(64)`, key | The SHA-256 of the scope, the method, the path and the key. |
| `fingerprint` | `char(64)`      | The SHA-256 of the request.                                 |
| `state`       | `varchar(16)`   | `in-flight` or `completed`.                                 |
| `token`       | `varchar(64)`   | The token of the claim.                                     |
| `status`      | `int`, null     | The saved status.                                           |
| `headers`     | `text`          | The saved headers, as JSON pairs.                           |
| `body`        | bytes, null     | The saved body.                                             |
| `expires_at`  | `bigint`        | The expiry time, in milliseconds since 1970 (UTC).          |

A record is live until `expires_at`, inclusive.

## How a claim works

- On PostgreSQL and SQLite, a claim is one statement:
  `INSERT … ON CONFLICT (store_key) DO UPDATE … WHERE expires_at < now`. Then the store reads
  the row.
- On the other providers, a claim is an `UPDATE … WHERE expires_at < now`, then an `INSERT`.
  The primary key refuses the `INSERT` when another claim was first.
- A save and a release are an `UPDATE` and a `DELETE` with the condition
  `state = 'in-flight' AND token = <token>`.

The tests run the second form on PostgreSQL and SQLite too. No test runs SQL Server or MySQL.

## Delete the expired records

An expired record does no harm, but it takes space. Call `DeleteExpiredAsync` from a background
job, for example one time each hour:

```csharp
var store = (EntityFrameworkStore<IdempotencyDbContext>)app.Services.GetRequiredService<IIdempotencyStore>();
var deleted = await store.DeleteExpiredAsync();
```
