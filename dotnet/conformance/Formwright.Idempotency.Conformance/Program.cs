// The conformance app on ASP.NET Core, for `pnpm conformance` (the Idempotency Protocol, FR-10):
//
//   FW_IDEM_PROFILE=default dotnet run -c Release --project dotnet/conformance/Formwright.Idempotency.Conformance -- 4351 memory
//
// The second argument is the store: memory, redis (FW_IDEM_REDIS_URL) or sql (FW_IDEM_POSTGRES_URL).
using Formwright.Idempotency;
using Formwright.Idempotency.Conformance;
using Formwright.Idempotency.EntityFrameworkCore;
using Formwright.Idempotency.Redis;
using Microsoft.EntityFrameworkCore;
using StackExchange.Redis;

var port = args.Length > 0 ? int.Parse(args[0], System.Globalization.CultureInfo.InvariantCulture) : 4351;
var storeName = args.Length > 1 ? args[1] : "memory";
var profile = Profiles.From(Environment.GetEnvironmentVariable("FW_IDEM_PROFILE"));

var builder = WebApplication.CreateBuilder();
builder.WebHost.UseUrls($"http://127.0.0.1:{port}");
builder.Logging.SetMinimumLevel(LogLevel.Warning);

switch (storeName)
{
    case "memory":
        builder.Services.AddSingleton<IIdempotencyStore>(new MemoryStore());
        break;
    case "redis":
        var redis = await ConnectionMultiplexer.ConnectAsync(RedisUrls.ToConfigurationOptions(Variable("FW_IDEM_REDIS_URL")));
        builder.Services.AddSingleton<IConnectionMultiplexer>(redis);
        builder.Services.AddSingleton<IIdempotencyStore, RedisStore>();
        break;
    case "sql":
        var connection = PostgresUrl.ToConnectionString(Variable("FW_IDEM_POSTGRES_URL"));
        builder.Services.AddPooledDbContextFactory<IdempotencyDbContext>(options => options.UseNpgsql(connection));
        builder.Services.AddEntityFrameworkIdempotencyStore<IdempotencyDbContext>();
        break;
    default:
        throw new ArgumentException($"The store must be memory, redis or sql, not {storeName}.");
}

builder.Services.AddIdempotency(options =>
{
    options.Scope = context => context.Request.Headers["X-User"].FirstOrDefault();
    Profiles.Apply(options, profile);
});

var app = builder.Build();

if (storeName == "sql")
{
    var factory = app.Services.GetRequiredService<IDbContextFactory<IdempotencyDbContext>>();
    await using var db = await factory.CreateDbContextAsync();
    await db.Database.MigrateAsync();
}

app.UseIdempotency();
ConformanceHandler.Map(app);

await app.StartAsync();
Console.WriteLine($"The ASP.NET Core conformance app ({storeName}, {profile}) listens on http://127.0.0.1:{port}");
await app.WaitForShutdownAsync();

static string Variable(string name) =>
    Environment.GetEnvironmentVariable(name) is { Length: > 0 } value
        ? value
        : throw new InvalidOperationException($"Set {name}.");
