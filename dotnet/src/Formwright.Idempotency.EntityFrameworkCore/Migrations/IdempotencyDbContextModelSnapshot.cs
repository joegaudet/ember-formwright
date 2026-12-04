using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;

namespace Formwright.Idempotency.EntityFrameworkCore.Migrations;

/// <summary>The model after the last migration. A test checks that it matches the model.</summary>
[DbContext(typeof(IdempotencyDbContext))]
internal sealed class IdempotencyDbContextModelSnapshot : ModelSnapshot
{
    /// <inheritdoc />
    protected override void BuildModel(ModelBuilder modelBuilder)
    {
        modelBuilder.HasAnnotation("ProductVersion", "8.0.34");

        modelBuilder.Entity("Formwright.Idempotency.EntityFrameworkCore.IdempotencyRecord", b =>
        {
            b.Property<string>("StoreKey").HasMaxLength(64).HasColumnName("store_key").IsFixedLength();
            b.Property<byte[]>("Body").HasColumnName("body");
            b.Property<long>("ExpiresAt").HasColumnName("expires_at");
            b.Property<string>("Fingerprint").IsRequired().HasMaxLength(64).HasColumnName("fingerprint").IsFixedLength();
            b.Property<string>("Headers").IsRequired().HasColumnName("headers");
            b.Property<string>("State").IsRequired().HasMaxLength(16).HasColumnName("state");
            b.Property<int?>("Status").HasColumnName("status");
            b.Property<string>("Token").IsRequired().HasMaxLength(64).HasColumnName("token");
            b.HasKey("StoreKey");
            b.ToTable("idempotency_records");
        });
    }
}
