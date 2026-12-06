using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace Formwright.Idempotency.EntityFrameworkCore;

/// <summary>One row of the table <c>idempotency_records</c>.</summary>
public sealed class IdempotencyRecord
{
    /// <summary>The state of a record in flight.</summary>
    public const string InFlight = "in-flight";

    /// <summary>The state of a completed record.</summary>
    public const string Completed = "completed";

    /// <summary>The hashed key of the record: 64 hex characters, the primary key.</summary>
    public string StoreKey { get; set; } = "";

    /// <summary>The fingerprint of the request: 64 hex characters.</summary>
    public string Fingerprint { get; set; } = "";

    /// <summary><see cref="InFlight"/> or <see cref="Completed"/>.</summary>
    public string State { get; set; } = "";

    /// <summary>The token of the claim.</summary>
    public string Token { get; set; } = "";

    /// <summary>The saved status. It is null in flight.</summary>
    public int? Status { get; set; }

    /// <summary>The saved headers: a JSON array of <c>[name, value]</c> pairs.</summary>
    public string Headers { get; set; } = "[]";

    /// <summary>The saved body. It is null in flight.</summary>
    public byte[]? Body { get; set; }

    /// <summary>The expiry in milliseconds since the Unix epoch: the lock in flight, the ttl when completed.</summary>
    public long ExpiresAt { get; set; }
}

/// <summary>The mapping of <see cref="IdempotencyRecord"/> to the table <c>idempotency_records</c>.</summary>
public sealed class IdempotencyRecordConfiguration : IEntityTypeConfiguration<IdempotencyRecord>
{
    /// <inheritdoc />
    public void Configure(EntityTypeBuilder<IdempotencyRecord> builder)
    {
        ArgumentNullException.ThrowIfNull(builder);
        builder.ToTable("idempotency_records");
        builder.HasKey(r => r.StoreKey);
        builder.Property(r => r.StoreKey).HasColumnName("store_key").HasMaxLength(64).IsFixedLength();
        builder.Property(r => r.Fingerprint).HasColumnName("fingerprint").HasMaxLength(64).IsFixedLength();
        builder.Property(r => r.State).HasColumnName("state").HasMaxLength(16);
        builder.Property(r => r.Token).HasColumnName("token").HasMaxLength(64);
        builder.Property(r => r.Status).HasColumnName("status");
        builder.Property(r => r.Headers).HasColumnName("headers");
        builder.Property(r => r.Body).HasColumnName("body");
        builder.Property(r => r.ExpiresAt).HasColumnName("expires_at");
    }
}

/// <summary>Adds the records to the model of a context.</summary>
public static class IdempotencyModelBuilderExtensions
{
    /// <summary>
    /// Maps <see cref="IdempotencyRecord"/> to the table <c>idempotency_records</c>. Call it in
    /// <c>OnModelCreating</c> of your own context, then add a migration for the table.
    /// </summary>
    /// <param name="modelBuilder">The model builder.</param>
    /// <returns>The model builder.</returns>
    public static ModelBuilder AddIdempotencyRecords(this ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);
        return modelBuilder.ApplyConfiguration(new IdempotencyRecordConfiguration());
    }
}

/// <summary>
/// A context with the records only. Its migration, <c>CreateIdempotencyRecords</c>, makes the
/// table: call <c>Database.MigrateAsync()</c> at startup, or use your own context with
/// <see cref="IdempotencyModelBuilderExtensions.AddIdempotencyRecords"/>.
/// </summary>
public class IdempotencyDbContext : DbContext
{
    /// <summary>A context with options.</summary>
    /// <param name="options">The options, for example <c>UseNpgsql</c>.</param>
    public IdempotencyDbContext(DbContextOptions<IdempotencyDbContext> options)
        : base(options)
    {
    }

    /// <summary>The records.</summary>
    public DbSet<IdempotencyRecord> IdempotencyRecords => Set<IdempotencyRecord>();

    /// <inheritdoc />
    protected override void OnModelCreating(ModelBuilder modelBuilder) => modelBuilder.AddIdempotencyRecords();
}
