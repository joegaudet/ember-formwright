using Npgsql;

namespace Formwright.Idempotency.Conformance;

/// <summary>Reads a Postgres URL, as in <c>FW_IDEM_POSTGRES_URL</c>. The tests link this file too.</summary>
public static class PostgresUrl
{
    /// <summary>
    /// The Npgsql connection string of a URL such as
    /// <c>postgres://postgres:postgres@127.0.0.1:5432/fw_idem_dotnet</c>.
    /// </summary>
    /// <param name="url">The URL. The scheme is <c>postgres</c> or <c>postgresql</c>.</param>
    /// <returns>The connection string.</returns>
    public static string ToConnectionString(string url)
    {
        var uri = new Uri(url);
        if (uri.Scheme is not ("postgres" or "postgresql")) throw new ArgumentException($"Not a Postgres URL: {url}", nameof(url));
        var userInfo = uri.UserInfo.Split(':', 2);
        var builder = new NpgsqlConnectionStringBuilder
        {
            Host = uri.Host,
            Port = uri.Port > 0 ? uri.Port : 5432,
            Database = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')),
            Username = Uri.UnescapeDataString(userInfo[0]),
        };
        if (userInfo.Length > 1) builder.Password = Uri.UnescapeDataString(userInfo[1]);
        return builder.ConnectionString;
    }
}
