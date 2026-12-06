using System.Runtime.CompilerServices;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;

[assembly: InternalsVisibleTo("Formwright.Idempotency.Tests")]

namespace Formwright.Idempotency.EntityFrameworkCore;

/// <summary>Registers an <see cref="EntityFrameworkStore{TContext}"/>.</summary>
public static class EntityFrameworkStoreServiceCollectionExtensions
{
    /// <summary>
    /// Registers an <see cref="EntityFrameworkStore{TContext}"/> as the <see cref="IIdempotencyStore"/>
    /// of the app. It needs an <see cref="IDbContextFactory{TContext}"/>: call
    /// <c>AddDbContextFactory&lt;TContext&gt;</c> or <c>AddPooledDbContextFactory&lt;TContext&gt;</c>.
    /// </summary>
    /// <typeparam name="TContext">A context with the records.</typeparam>
    /// <param name="services">The services.</param>
    /// <returns>The services.</returns>
    public static IServiceCollection AddEntityFrameworkIdempotencyStore<TContext>(this IServiceCollection services)
        where TContext : DbContext
    {
        ArgumentNullException.ThrowIfNull(services);
        services.AddSingleton<IIdempotencyStore>(provider => new EntityFrameworkStore<TContext>(
            provider.GetRequiredService<IDbContextFactory<TContext>>(),
            provider.GetService<TimeProvider>() ?? TimeProvider.System));
        return services;
    }
}

/// <summary>
/// A store in a SQL database through EF Core, for an app with more than one process. The
/// records are in the table <c>idempotency_records</c>. On PostgreSQL and SQLite, a claim is one
/// <c>INSERT … ON CONFLICT DO UPDATE … WHERE expires_at &lt; now</c>. On the other providers, it
/// is an <c>UPDATE … WHERE expires_at &lt; now</c>, then an <c>INSERT</c> that the primary key
/// refuses when another claim was first.
/// </summary>
/// <typeparam name="TContext">A context with the records (<see cref="IdempotencyDbContext"/>, or your own).</typeparam>
public sealed class EntityFrameworkStore<TContext> : IIdempotencyStore
    where TContext : DbContext
{
    // A claim retries when the record that blocked it is gone before the read.
    private const int Attempts = 5;

    private readonly IDbContextFactory<TContext> _contextFactory;
    private readonly TimeProvider _time;
    private Plan? _plan;

    /// <summary>A store on a context factory.</summary>
    /// <param name="contextFactory">Makes a short-lived context for each call.</param>
    /// <param name="timeProvider">The clock of the expiry times. The default is the system clock.</param>
    public EntityFrameworkStore(IDbContextFactory<TContext> contextFactory, TimeProvider? timeProvider = null)
    {
        ArgumentNullException.ThrowIfNull(contextFactory);
        _contextFactory = contextFactory;
        _time = timeProvider ?? TimeProvider.System;
    }

    /// <summary>Use the claim of the other providers on PostgreSQL and SQLite too. For tests.</summary>
    internal bool PortableClaim { get; init; }

    /// <inheritdoc />
    public async Task<ClaimResult> ClaimAsync(string storeKey, string fingerprint, TimeSpan lockTimeout, CancellationToken cancellationToken = default)
    {
        var db = await _contextFactory.CreateDbContextAsync(cancellationToken).ConfigureAwait(false);
        await using var _ = db.ConfigureAwait(false);
        var plan = Check(db);
        Exception? lastError = null;
        for (var attempt = 0; attempt < Attempts; attempt++)
        {
            var now = Now();
            var token = StoreTokens.New();
            var expiresAt = now + Milliseconds(lockTimeout);
            try
            {
                var claimed = plan.UpsertSql is null
                    ? await PortableClaimAsync(db, storeKey, fingerprint, token, expiresAt, now, cancellationToken).ConfigureAwait(false)
                    : await db.Database.ExecuteSqlRawAsync(plan.UpsertSql, [storeKey, fingerprint, token, expiresAt, now], cancellationToken).ConfigureAwait(false) == 1;
                if (claimed) return new ClaimResult.Claimed(token);
            }
            catch (DbUpdateException error)
            {
                // The primary key refused the INSERT: another claim was first. Read its record.
                db.ChangeTracker.Clear();
                lastError = error;
            }
            var record = await db.Set<IdempotencyRecord>()
                .AsNoTracking()
                .FirstOrDefaultAsync(r => r.StoreKey == storeKey, cancellationToken)
                .ConfigureAwait(false);
            if (record is not null && record.ExpiresAt >= now) return ToClaim(record);
        }
        throw new InvalidOperationException($"The EF Core store could not claim {storeKey} in {Attempts} attempts.", lastError);
    }

    /// <inheritdoc />
    public async Task CompleteAsync(string storeKey, string token, SavedResponse response, TimeSpan ttl, CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(response);
        var db = await _contextFactory.CreateDbContextAsync(cancellationToken).ConfigureAwait(false);
        await using var _ = db.ConfigureAwait(false);
        Check(db);
        int? status = response.Status;
        var headers = StoreJson.HeadersToJson(response.Headers);
        var body = response.Body;
        var expiresAt = Now() + Milliseconds(ttl);
        await db.Set<IdempotencyRecord>()
            .Where(r => r.StoreKey == storeKey && r.State == IdempotencyRecord.InFlight && r.Token == token)
            .ExecuteUpdateAsync(
                set => set
                    .SetProperty(r => r.State, IdempotencyRecord.Completed)
                    .SetProperty(r => r.Status, status)
                    .SetProperty(r => r.Headers, headers)
                    .SetProperty(r => r.Body, body)
                    .SetProperty(r => r.ExpiresAt, expiresAt),
                cancellationToken)
            .ConfigureAwait(false);
    }

    /// <inheritdoc />
    public async Task ReleaseAsync(string storeKey, string token, CancellationToken cancellationToken = default)
    {
        var db = await _contextFactory.CreateDbContextAsync(cancellationToken).ConfigureAwait(false);
        await using var _ = db.ConfigureAwait(false);
        Check(db);
        await db.Set<IdempotencyRecord>()
            .Where(r => r.StoreKey == storeKey && r.State == IdempotencyRecord.InFlight && r.Token == token)
            .ExecuteDeleteAsync(cancellationToken)
            .ConfigureAwait(false);
    }

    /// <summary>
    /// Deletes each expired record. An expired record does no harm, but it takes space: call
    /// this from a background job, for example one time each hour.
    /// </summary>
    /// <param name="cancellationToken">Cancels the call.</param>
    /// <returns>The number of deleted records.</returns>
    public async Task<int> DeleteExpiredAsync(CancellationToken cancellationToken = default)
    {
        var db = await _contextFactory.CreateDbContextAsync(cancellationToken).ConfigureAwait(false);
        await using var _ = db.ConfigureAwait(false);
        Check(db);
        var now = Now();
        return await db.Set<IdempotencyRecord>().Where(r => r.ExpiresAt < now).ExecuteDeleteAsync(cancellationToken).ConfigureAwait(false);
    }

    private static async Task<bool> PortableClaimAsync(
        TContext db,
        string storeKey,
        string fingerprint,
        string token,
        long expiresAt,
        long now,
        CancellationToken cancellationToken)
    {
        var records = db.Set<IdempotencyRecord>();
        var taken = await records
            .Where(r => r.StoreKey == storeKey && r.ExpiresAt < now)
            .ExecuteUpdateAsync(
                set => set
                    .SetProperty(r => r.Fingerprint, fingerprint)
                    .SetProperty(r => r.State, IdempotencyRecord.InFlight)
                    .SetProperty(r => r.Token, token)
                    .SetProperty(r => r.Status, (int?)null)
                    .SetProperty(r => r.Headers, "[]")
                    .SetProperty(r => r.Body, (byte[]?)null)
                    .SetProperty(r => r.ExpiresAt, expiresAt),
                cancellationToken)
            .ConfigureAwait(false);
        if (taken == 1) return true;
        records.Add(new IdempotencyRecord
        {
            StoreKey = storeKey,
            Fingerprint = fingerprint,
            State = IdempotencyRecord.InFlight,
            Token = token,
            ExpiresAt = expiresAt,
        });
        await db.SaveChangesAsync(cancellationToken).ConfigureAwait(false);
        return true;
    }

    private static ClaimResult ToClaim(IdempotencyRecord record) =>
        record.State == IdempotencyRecord.Completed
            ? new ClaimResult.Completed(
                record.Fingerprint,
                new SavedResponse(record.Status ?? 200, StoreJson.HeadersFromJson(record.Headers), record.Body ?? []))
            : new ClaimResult.InFlight(record.Fingerprint);

    private long Now() => _time.GetUtcNow().ToUnixTimeMilliseconds();

    private static long Milliseconds(TimeSpan time) => (long)Math.Ceiling(time.TotalMilliseconds);

    // Checks the model one time, and builds the ON CONFLICT statement for PostgreSQL and SQLite.
    private Plan Check(TContext db)
    {
        if (Volatile.Read(ref _plan) is { } known) return known;
        var entity = db.Model.FindEntityType(typeof(IdempotencyRecord))
            ?? throw new InvalidOperationException(
                $"{typeof(TContext).Name} has no {nameof(IdempotencyRecord)}. Call modelBuilder.AddIdempotencyRecords() in its OnModelCreating, or use IdempotencyDbContext.");
        var upsert = !PortableClaim && db.Database.ProviderName is "Npgsql.EntityFrameworkCore.PostgreSQL" or "Microsoft.EntityFrameworkCore.Sqlite";
        var plan = new Plan(upsert ? UpsertSql(entity, db.GetService<ISqlGenerationHelper>()) : null);
        Volatile.Write(ref _plan, plan);
        return plan;
    }

    private static string UpsertSql(IEntityType entity, ISqlGenerationHelper sql)
    {
        var tableName = entity.GetTableName()!;
        var schema = entity.GetSchema();
        var table = StoreObjectIdentifier.Table(tableName, schema);
        string Column(string property) => sql.DelimitIdentifier(entity.FindProperty(property)!.GetColumnName(table)!);
        var storeKey = Column(nameof(IdempotencyRecord.StoreKey));
        var fingerprint = Column(nameof(IdempotencyRecord.Fingerprint));
        var state = Column(nameof(IdempotencyRecord.State));
        var token = Column(nameof(IdempotencyRecord.Token));
        var status = Column(nameof(IdempotencyRecord.Status));
        var headers = Column(nameof(IdempotencyRecord.Headers));
        var body = Column(nameof(IdempotencyRecord.Body));
        var expiresAt = Column(nameof(IdempotencyRecord.ExpiresAt));
        // Parameters: {0} store key, {1} fingerprint, {2} token, {3} expiry, {4} now.
        return $"INSERT INTO {sql.DelimitIdentifier(tableName, schema)} AS r ({storeKey}, {fingerprint}, {state}, {token}, {status}, {headers}, {body}, {expiresAt}) "
            + $"VALUES ({{0}}, {{1}}, '{IdempotencyRecord.InFlight}', {{2}}, NULL, '[]', NULL, {{3}}) "
            + $"ON CONFLICT ({storeKey}) DO UPDATE SET {fingerprint} = excluded.{fingerprint}, {state} = excluded.{state}, "
            + $"{token} = excluded.{token}, {status} = NULL, {headers} = excluded.{headers}, {body} = NULL, {expiresAt} = excluded.{expiresAt} "
            + $"WHERE r.{expiresAt} < {{4}}";
    }

    // The claim statement of the provider: null for the UPDATE, then INSERT, of the other providers.
    private sealed record Plan(string? UpsertSql);
}
