using Formwright.Idempotency.EntityFrameworkCore;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;
#if !NET9_0_OR_GREATER
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Migrations;
#endif

namespace Formwright.Idempotency.Tests;

/// <summary>A SQLite database in a temporary file, with the migration applied.</summary>
public sealed class SqliteDatabase : IDisposable
{
    private readonly string _file = Path.Combine(Path.GetTempPath(), $"fw-idem-dotnet-{Guid.NewGuid():N}.db");

    public string ConnectionString => $"Data Source={_file}";

    public DbContextOptions<IdempotencyDbContext> Options =>
        new DbContextOptionsBuilder<IdempotencyDbContext>().UseSqlite(ConnectionString).Options;

    public async Task MigrateAsync()
    {
        await using var db = new IdempotencyDbContext(Options);
        await db.Database.MigrateAsync(TestContext.Current.CancellationToken);
        await db.Database.ExecuteSqlRawAsync("PRAGMA journal_mode=WAL", TestContext.Current.CancellationToken);
    }

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        foreach (var suffix in new[] { "", "-wal", "-shm" })
            if (File.Exists(_file + suffix)) File.Delete(_file + suffix);
    }
}

/// <summary>The Postgres database of FW_IDEM_POSTGRES_URL, with the migration applied one time.</summary>
public static class PostgresDatabase
{
    private static readonly Lazy<Task> Migrated = new(async () =>
    {
        await using var db = new IdempotencyDbContext(Options());
        await db.Database.MigrateAsync();
    });

    public static DbContextOptions<IdempotencyDbContext> Options() =>
        new DbContextOptionsBuilder<IdempotencyDbContext>().UseNpgsql(Services.Postgres()).Options;

    public static async Task<DbContextOptions<IdempotencyDbContext>> MigratedOptionsAsync()
    {
        var options = Options();
        await Migrated.Value;
        return options;
    }
}

public abstract class EntityFrameworkStoreSuite : StoreSuite
{
    /// <summary>Use the claim of each provider (an UPDATE, then an INSERT), not ON CONFLICT.</summary>
    protected virtual bool Portable => false;

    protected abstract Task<DbContextOptions<IdempotencyDbContext>> MigratedOptionsAsync();

    protected override async Task<StoreUnderTest> OpenAsync()
    {
        var options = await MigratedOptionsAsync();
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        EntityFrameworkStore<IdempotencyDbContext> Store() =>
            new(new PooledDbContextFactory<IdempotencyDbContext>(options), clock) { PortableClaim = Portable };
        return new StoreUnderTest(Store(), Store(), clock);
    }
}

public sealed class SqliteStoreTests : EntityFrameworkStoreSuite, IDisposable
{
    private readonly SqliteDatabase _database = new();

    protected override async Task<DbContextOptions<IdempotencyDbContext>> MigratedOptionsAsync()
    {
        await _database.MigrateAsync();
        return _database.Options;
    }

    public void Dispose() => _database.Dispose();
}

public sealed class SqlitePortableStoreTests : EntityFrameworkStoreSuite, IDisposable
{
    private readonly SqliteDatabase _database = new();

    protected override bool Portable => true;

    protected override async Task<DbContextOptions<IdempotencyDbContext>> MigratedOptionsAsync()
    {
        await _database.MigrateAsync();
        return _database.Options;
    }

    public void Dispose() => _database.Dispose();
}

public sealed class PostgresStoreTests : EntityFrameworkStoreSuite
{
    protected override Task<DbContextOptions<IdempotencyDbContext>> MigratedOptionsAsync() => PostgresDatabase.MigratedOptionsAsync();
}

public sealed class PostgresPortableStoreTests : EntityFrameworkStoreSuite
{
    protected override bool Portable => true;

    protected override Task<DbContextOptions<IdempotencyDbContext>> MigratedOptionsAsync() => PostgresDatabase.MigratedOptionsAsync();
}

/// <summary>The migration, the model and the helpers of the EF Core store.</summary>
public sealed class EntityFrameworkStoreTests : IDisposable
{
    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    private readonly SqliteDatabase _sqlite = new();

    public void Dispose() => _sqlite.Dispose();

    [Fact]
    public async Task TheMigrationMatchesTheModelOnSqlite()
    {
        await _sqlite.MigrateAsync();
        await using var db = new IdempotencyDbContext(_sqlite.Options);
        Assert.Empty(await db.Database.GetPendingMigrationsAsync(Ct));
        Assert.False(HasPendingModelChanges(db));
    }

    [Fact]
    public async Task TheMigrationMatchesTheModelOnPostgres()
    {
        await using var db = new IdempotencyDbContext(await PostgresDatabase.MigratedOptionsAsync());
        Assert.Empty(await db.Database.GetPendingMigrationsAsync(Ct));
        Assert.False(HasPendingModelChanges(db));
    }

    [Fact]
    public async Task ThePostgresTableHasTheColumnsOfThePlan()
    {
        await using var db = new IdempotencyDbContext(await PostgresDatabase.MigratedOptionsAsync());
        var columns = await db.Database
            .SqlQueryRaw<ColumnInfo>(
                "SELECT column_name AS \"Name\", data_type AS \"Type\", character_maximum_length AS \"Length\", is_nullable AS \"Nullable\" " +
                "FROM information_schema.columns WHERE table_name = 'idempotency_records' AND table_schema = current_schema() ORDER BY ordinal_position")
            .ToListAsync(Ct);
        Assert.Equal(
            new[]
            {
                new ColumnInfo("store_key", "character", 64, "NO"),
                new ColumnInfo("fingerprint", "character", 64, "NO"),
                new ColumnInfo("state", "character varying", 16, "NO"),
                new ColumnInfo("token", "character varying", 64, "NO"),
                new ColumnInfo("status", "integer", null, "YES"),
                new ColumnInfo("headers", "text", null, "NO"),
                new ColumnInfo("body", "bytea", null, "YES"),
                new ColumnInfo("expires_at", "bigint", null, "NO"),
            },
            columns);
    }

    [Fact]
    public async Task AnAppContextCanHoldTheRecords()
    {
        var options = new DbContextOptionsBuilder<ShopContext>().UseSqlite($"Data Source=app-{Guid.NewGuid():N};Mode=Memory;Cache=Shared").Options;
        await using var keepAlive = new ShopContext(options);
        await keepAlive.Database.OpenConnectionAsync(Ct);
        await keepAlive.Database.EnsureCreatedAsync(Ct);

        var store = new EntityFrameworkStore<ShopContext>(new PooledDbContextFactory<ShopContext>(options));
        var key = IdempotencyProtocol.Sha256Hex("app");
        var print = IdempotencyProtocol.Sha256Hex("print");
        var claim = Assert.IsType<ClaimResult.Claimed>(await store.ClaimAsync(key, print, TimeSpan.FromMinutes(1), Ct));
        await store.CompleteAsync(key, claim.Token, new SavedResponse(201, [], [1, 2, 3]), TimeSpan.FromMinutes(1), Ct);
        Assert.IsType<ClaimResult.Completed>(await store.ClaimAsync(key, print, TimeSpan.FromMinutes(1), Ct));
        Assert.Equal(0, await keepAlive.Orders.CountAsync(Ct));
    }

    [Fact]
    public async Task AContextWithNoRecordsGetsAClearError()
    {
        var options = new DbContextOptionsBuilder<EmptyContext>().UseSqlite("Data Source=:memory:").Options;
        var store = new EntityFrameworkStore<EmptyContext>(new PooledDbContextFactory<EmptyContext>(options));
        var error = await Assert.ThrowsAsync<InvalidOperationException>(() => store.ClaimAsync("k", "f", TimeSpan.FromMinutes(1), Ct));
        Assert.Contains("AddIdempotencyRecords", error.Message);
    }

    [Fact]
    public async Task DeleteExpiredDropsOnlyTheExpiredRecords()
    {
        await _sqlite.MigrateAsync();
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        var store = new EntityFrameworkStore<IdempotencyDbContext>(new PooledDbContextFactory<IdempotencyDbContext>(_sqlite.Options), clock);
        var print = IdempotencyProtocol.Sha256Hex("print");
        await store.ClaimAsync(IdempotencyProtocol.Sha256Hex("short"), print, TimeSpan.FromSeconds(1), Ct);
        await store.ClaimAsync(IdempotencyProtocol.Sha256Hex("long"), print, TimeSpan.FromMinutes(1), Ct);
        clock.Advance(TimeSpan.FromSeconds(2));
        Assert.Equal(1, await store.DeleteExpiredAsync(Ct));
        await using var db = new IdempotencyDbContext(_sqlite.Options);
        Assert.Equal(1, await db.IdempotencyRecords.CountAsync(Ct));
    }

    [Fact]
    public async Task TheServiceHelperRegistersTheStore()
    {
        await _sqlite.MigrateAsync();
        var services = new ServiceCollection();
        services.AddDbContextFactory<IdempotencyDbContext>(o => o.UseSqlite(_sqlite.ConnectionString));
        services.AddEntityFrameworkIdempotencyStore<IdempotencyDbContext>();
        await using var provider = services.BuildServiceProvider();
        var store = provider.GetRequiredService<IIdempotencyStore>();
        Assert.IsType<EntityFrameworkStore<IdempotencyDbContext>>(store);
        Assert.IsType<ClaimResult.Claimed>(await store.ClaimAsync(IdempotencyProtocol.Sha256Hex("di"), IdempotencyProtocol.Sha256Hex("p"), TimeSpan.FromMinutes(1), Ct));
    }

    private static bool HasPendingModelChanges(DbContext db)
    {
#if NET9_0_OR_GREATER
        return db.Database.HasPendingModelChanges();
#else
        // The body of DatabaseFacade.HasPendingModelChanges of EF Core 9.
        var snapshot = db.GetService<IMigrationsAssembly>().ModelSnapshot?.Model;
        if (snapshot is IMutableModel mutable) snapshot = mutable.FinalizeModel();
        if (snapshot is not null) snapshot = db.GetService<IModelRuntimeInitializer>().Initialize(snapshot);
        return db.GetService<IMigrationsModelDiffer>().HasDifferences(
            snapshot?.GetRelationalModel(),
            db.GetService<IDesignTimeModel>().Model.GetRelationalModel());
#endif
    }

    public sealed record ColumnInfo(string Name, string Type, int? Length, string Nullable);

    public sealed class Order
    {
        public int Id { get; set; }
    }

    public sealed class ShopContext(DbContextOptions<ShopContext> options) : DbContext(options)
    {
        public DbSet<Order> Orders => Set<Order>();

        protected override void OnModelCreating(ModelBuilder modelBuilder) => modelBuilder.AddIdempotencyRecords();
    }

    public sealed class EmptyContext(DbContextOptions<EmptyContext> options) : DbContext(options);
}
