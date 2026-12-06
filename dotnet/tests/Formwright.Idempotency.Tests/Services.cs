using Formwright.Idempotency.Redis;
using Npgsql;
using StackExchange.Redis;

namespace Formwright.Idempotency.Tests;

/// <summary>
/// The Redis server and the Postgres database of the tests. The tests that use one run only when
/// its variable is set: <c>FW_IDEM_REDIS_URL</c> or <c>FW_IDEM_POSTGRES_URL</c>.
/// </summary>
internal static class Services
{
    public static readonly string? RedisUrl = Variable("FW_IDEM_REDIS_URL");
    public static readonly string? PostgresUrl = Variable("FW_IDEM_POSTGRES_URL");

    private static readonly Lazy<Task<ConnectionMultiplexer>> FirstRedis = new(ConnectRedis);
    private static readonly Lazy<Task<ConnectionMultiplexer>> SecondRedis = new(ConnectRedis);

    /// <summary>Two connections to Redis, as from two processes.</summary>
    public static async Task<(ConnectionMultiplexer First, ConnectionMultiplexer Second)> RedisAsync()
    {
        Assert.SkipWhen(RedisUrl is null, "FW_IDEM_REDIS_URL is not set.");
        return (await FirstRedis.Value, await SecondRedis.Value);
    }

    /// <summary>
    /// The Npgsql connection string of FW_IDEM_POSTGRES_URL. The pool has at most 10
    /// connections: the 50 concurrent claims wait for a connection, and the tests of the two
    /// target frameworks, which run at the same time, stay far under max_connections.
    /// </summary>
    public static string Postgres()
    {
        Assert.SkipWhen(PostgresUrl is null, "FW_IDEM_POSTGRES_URL is not set.");
        return new NpgsqlConnectionStringBuilder(Conformance.PostgresUrl.ToConnectionString(PostgresUrl!)) { MaxPoolSize = 10 }.ConnectionString;
    }

    private static Task<ConnectionMultiplexer> ConnectRedis() =>
        ConnectionMultiplexer.ConnectAsync(RedisUrls.ToConfigurationOptions(RedisUrl!));

    private static string? Variable(string name) =>
        Environment.GetEnvironmentVariable(name) is { Length: > 0 } value ? value : null;
}
