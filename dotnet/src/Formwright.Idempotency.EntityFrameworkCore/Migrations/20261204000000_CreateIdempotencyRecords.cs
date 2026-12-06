using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Formwright.Idempotency.EntityFrameworkCore.Migrations;

/// <summary>
/// Makes the table <c>idempotency_records</c>. The columns have no provider type, so the same
/// migration works on PostgreSQL, SQLite, SQL Server and MySQL: each provider maps the length.
/// </summary>
[DbContext(typeof(IdempotencyDbContext))]
[Migration("20261204000000_CreateIdempotencyRecords")]
public sealed class CreateIdempotencyRecords : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);
        migrationBuilder.CreateTable(
            name: "idempotency_records",
            columns: table => new
            {
                store_key = table.Column<string>(maxLength: 64, fixedLength: true, nullable: false),
                fingerprint = table.Column<string>(maxLength: 64, fixedLength: true, nullable: false),
                state = table.Column<string>(maxLength: 16, nullable: false),
                token = table.Column<string>(maxLength: 64, nullable: false),
                status = table.Column<int>(nullable: true),
                headers = table.Column<string>(nullable: false),
                body = table.Column<byte[]>(nullable: true),
                expires_at = table.Column<long>(nullable: false),
            },
            constraints: table => table.PrimaryKey("PK_idempotency_records", x => x.store_key));
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        ArgumentNullException.ThrowIfNull(migrationBuilder);
        migrationBuilder.DropTable(name: "idempotency_records");
    }
}
