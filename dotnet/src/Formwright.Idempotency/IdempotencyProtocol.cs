using System.Buffers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;

namespace Formwright.Idempotency;

/// <summary>The defaults of the options.</summary>
public static class IdempotencyDefaults
{
    /// <summary>The methods that the middleware protects.</summary>
    public static readonly IReadOnlyList<string> Methods = ["POST", "PATCH"];

    /// <summary>How long a completed record stays: 24 hours.</summary>
    public static readonly TimeSpan Ttl = TimeSpan.FromHours(24);

    /// <summary>How long an in-flight record stays: 60 seconds.</summary>
    public static readonly TimeSpan LockTimeout = TimeSpan.FromSeconds(60);

    /// <summary>A bigger request body passes with no protection: 10 MiB.</summary>
    public static readonly long MaxBodyBytes = 10_485_760;

    /// <summary>A bigger response is replayed with an empty body: 1 MiB.</summary>
    public static readonly long MaxResponseBytes = 1_048_576;
}

/// <summary>
/// The pure rules of the Idempotency Protocol, version 1: the key, the scope, the store key, the
/// fingerprint, the saved response and the problems. The vectors in <c>protocol/vectors/</c>
/// define each case.
/// </summary>
public static class IdempotencyProtocol
{
    /// <summary>The name of the request header.</summary>
    public const string IdempotencyHeader = "Idempotency-Key";

    /// <summary>
    /// The published format of a key: 16 to 255 characters from <c>A-Z</c>, <c>a-z</c>,
    /// <c>0-9</c>, <c>.</c>, <c>_</c>, <c>:</c> and <c>-</c>. A UUID matches it.
    /// </summary>
    public const string KeyPattern = "^[A-Za-z0-9._:-]{16,255}$";

    /// <summary>The base of each problem type: the guide page.</summary>
    public const string ProblemTypeBase = "https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md";

    /// <summary>The header that marks a replay.</summary>
    public static readonly KeyValuePair<string, string> ReplayedHeader = new("Idempotent-Replayed", "true");

    /// <summary>The response headers that a record keeps. <c>SaveHeaders</c> adds more.</summary>
    public static readonly IReadOnlyList<string> SavedHeaderNames =
        ["content-type", "content-language", "location", "etag", "last-modified", "cache-control", "link"];

    /// <summary>The response headers that a record never keeps, also when <c>SaveHeaders</c> names them.</summary>
    public static readonly IReadOnlyList<string> NeverSavedHeaderNames = ["set-cookie", "content-length", "transfer-encoding"];

    /// <summary>
    /// The four problems. The title and the detail of <c>missing-key</c>, <c>in-progress</c> and
    /// <c>key-reused</c> are the text of draft-ietf-httpapi-idempotency-key-header-09, section 2.7.
    /// </summary>
    public static readonly IReadOnlyDictionary<ProblemName, IdempotencyProblem> Problems = new Dictionary<ProblemName, IdempotencyProblem>
    {
        [ProblemName.MissingKey] = Problem(
            ProblemName.MissingKey,
            400,
            "Idempotency-Key is missing",
            "This operation is idempotent and it requires correct usage of Idempotency Key."),
        [ProblemName.InvalidKey] = Problem(
            ProblemName.InvalidKey,
            400,
            "Idempotency-Key is not valid",
            "An Idempotency-Key is a string of 16 to 255 characters from A-Z, a-z, 0-9, \".\", \"_\", \":\" and \"-\"."),
        [ProblemName.InProgress] = Problem(
            ProblemName.InProgress,
            409,
            "A request is outstanding for this Idempotency-Key",
            "A request with the same Idempotency-Key for the same operation is being processed or is outstanding."),
        [ProblemName.KeyReused] = Problem(
            ProblemName.KeyReused,
            422,
            "Idempotency-Key is already used",
            "This operation is idempotent and it requires correct usage of Idempotency Key. Idempotency Key must not be reused across different payloads of this operation."),
    };

    private static readonly Dictionary<ProblemName, SavedResponse> ProblemResponses =
        Enum.GetValues<ProblemName>().ToDictionary(name => name, BuildProblemResponse);

    private static readonly byte[] Crlf = "\r\n"u8.ToArray();

    /// <summary>
    /// Reads the value of the Idempotency-Key header. The value is a Structured Field string
    /// (<c>"8e03978e-…"</c>) or, as Stripe clients send it, a bare token.
    /// </summary>
    /// <param name="header">
    /// The field value after the framework joins repeated lines, or <c>null</c> when the
    /// request has no such header.
    /// </param>
    /// <returns>Valid with the key, missing for no value, or invalid.</returns>
    public static KeyResult ParseKey(string? header)
    {
        if (header is null) return KeyResult.Missing;
        var value = header.AsSpan().Trim(" \t");
        if (value.IsEmpty) return KeyResult.Missing;
        var candidate = value;
        if (value.Length >= 2 && value[0] == '"' && value[^1] == '"' && value[1..^1].IndexOfAny('"', '\\') < 0)
            candidate = value[1..^1];
        return IsKey(candidate) ? new KeyResult(KeyResultKind.Valid, candidate.ToString()) : KeyResult.Invalid;
    }

    /// <summary>
    /// The default scope of a request: <c>user:&lt;id&gt;</c> for a signed-in user, else
    /// <c>authorization:&lt;SHA-256 of the Authorization header&gt;</c>, else <c>anonymous</c>.
    /// An empty value counts as no value.
    /// </summary>
    /// <param name="user">The id of the user that the framework knows, if any.</param>
    /// <param name="authorization">The value of the Authorization header, if any.</param>
    /// <returns>The scope that <see cref="StoreKey"/> joins with the key.</returns>
    public static string DefaultScope(string? user, string? authorization)
    {
        if (!string.IsNullOrEmpty(user)) return $"user:{user}";
        if (!string.IsNullOrEmpty(authorization)) return $"authorization:{Sha256Hex(authorization)}";
        return "anonymous";
    }

    /// <summary>
    /// The key of a record in the store: the hex SHA-256 of the scope, the method, the path and
    /// the key, with a line feed between each part. A store dump shows no client key.
    /// </summary>
    /// <param name="scope">The scope of the request (<see cref="DefaultScope"/>).</param>
    /// <param name="method">The request method. It is put in upper case.</param>
    /// <param name="path">The request path as received, with no query string.</param>
    /// <param name="key">The parsed idempotency key.</param>
    /// <returns>64 lower-case hex characters.</returns>
    public static string StoreKey(string scope, string method, string path, string key) =>
        Sha256Hex($"{scope}\n{method.ToUpperInvariant()}\n{path}\n{key}");

    /// <summary>The hex SHA-256 of the UTF-8 bytes of a text.</summary>
    /// <param name="text">The text.</param>
    /// <returns>64 lower-case hex characters.</returns>
    public static string Sha256Hex(string text)
    {
        var length = Encoding.UTF8.GetByteCount(text);
        var rented = length <= 1024 ? null : ArrayPool<byte>.Shared.Rent(length);
        try
        {
            Span<byte> bytes = rented ?? stackalloc byte[length];
            Encoding.UTF8.GetBytes(text, bytes);
            return Sha256Hex(bytes[..length]);
        }
        finally
        {
            if (rented is not null) ArrayPool<byte>.Shared.Return(rented);
        }
    }

    /// <summary>The hex SHA-256 of bytes.</summary>
    /// <param name="bytes">The bytes.</param>
    /// <returns>64 lower-case hex characters.</returns>
    public static string Sha256Hex(ReadOnlySpan<byte> bytes)
    {
        Span<byte> digest = stackalloc byte[SHA256.HashSizeInBytes];
        SHA256.HashData(bytes, digest);
        return Hex(digest);
    }

    /// <summary>The boundary of a <c>multipart/form-data</c> content type.</summary>
    /// <param name="contentType">The value of the Content-Type header.</param>
    /// <returns>The boundary, or <c>null</c> for another media type or no boundary parameter.</returns>
    public static string? BoundaryOf(string? contentType)
    {
        if (string.IsNullOrEmpty(contentType)) return null;
        var parts = contentType.Split(';');
        if (!parts[0].Trim().Equals("multipart/form-data", StringComparison.OrdinalIgnoreCase)) return null;
        foreach (var parameter in parts.Skip(1))
        {
            var equals = parameter.IndexOf('=');
            if (equals < 0 || !parameter[..equals].Trim().Equals("boundary", StringComparison.OrdinalIgnoreCase)) continue;
            var value = parameter[(equals + 1)..].Trim();
            if (value.Length >= 2 && value[0] == '"' && value[^1] == '"') value = value[1..^1];
            return value.Length == 0 ? null : value;
        }
        return null;
    }

    /// <summary>
    /// Splits a <c>multipart/form-data</c> body into its parts, without the boundary lines. A
    /// browser makes a new boundary for each send, so the fingerprint uses the parts only.
    /// </summary>
    /// <param name="body">The raw body.</param>
    /// <param name="boundary">The boundary from <see cref="BoundaryOf"/>.</param>
    /// <returns>
    /// The bytes of each part (headers and content), or <c>null</c> when the body has no
    /// delimiter or no closing delimiter.
    /// </returns>
    public static IReadOnlyList<ReadOnlyMemory<byte>>? MultipartParts(ReadOnlyMemory<byte> body, string boundary)
    {
        var delimiter = Encoding.UTF8.GetBytes($"--{boundary}");
        var next = new byte[delimiter.Length + 2];
        Crlf.CopyTo(next, 0);
        delimiter.CopyTo(next, 2);
        var span = body.Span;

        int position;
        if (span.StartsWith(delimiter)) position = 0;
        else
        {
            var found = span.IndexOf(next);
            if (found < 0) return null;
            position = found + 2;
        }
        var parts = new List<ReadOnlyMemory<byte>>();
        for (;;)
        {
            position += delimiter.Length;
            if (position + 1 < span.Length && span[position] == '-' && span[position + 1] == '-') return parts;
            var lineEnd = IndexOf(span, Crlf, position);
            if (lineEnd < 0) return null;
            var start = lineEnd + 2;
            var end = IndexOf(span, next, start);
            if (end < 0) return null;
            parts.Add(body[start..end]);
            position = end + 2;
        }
    }

    /// <summary>
    /// The fingerprint of a request: the hex SHA-256 of the method, the target and the body, with
    /// a line feed between each part. For <c>multipart/form-data</c>, the body is
    /// <c>multipart/form-data</c> LF, then the hex SHA-256 of each part and LF.
    /// </summary>
    /// <param name="method">The request method. It is put in upper case.</param>
    /// <param name="target">The request target as received: the path and the query string.</param>
    /// <param name="contentType">The Content-Type header, if any.</param>
    /// <param name="body">The raw body bytes.</param>
    /// <returns>64 lower-case hex characters.</returns>
    public static string Fingerprint(string method, string target, string? contentType, ReadOnlyMemory<byte> body)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        hash.AppendData(Encoding.UTF8.GetBytes($"{method.ToUpperInvariant()}\n{target}\n"));
        var boundary = BoundaryOf(contentType);
        var parts = boundary is null ? null : MultipartParts(body, boundary);
        if (parts is null) hash.AppendData(body.Span);
        else
        {
            var canonical = new StringBuilder("multipart/form-data\n", 20 + (parts.Count * 65));
            foreach (var part in parts) canonical.Append(Sha256Hex(part.Span)).Append('\n');
            hash.AppendData(Encoding.UTF8.GetBytes(canonical.ToString()));
        }
        Span<byte> digest = stackalloc byte[SHA256.HashSizeInBytes];
        hash.GetHashAndReset(digest);
        return Hex(digest);
    }

    /// <summary>
    /// What the middleware does with a record after the handler. A 5xx, a 408, a 425 and a 429
    /// release the record, so that a retry runs the handler again. Each other status is saved.
    /// </summary>
    /// <param name="status">The status of the handler response.</param>
    /// <param name="saveServerErrors">Save a 5xx too, as Stripe does.</param>
    /// <returns>Save or release.</returns>
    public static RecordDecision SaveDecision(int status, bool saveServerErrors = false)
    {
        if (status is 408 or 425 or 429) return RecordDecision.Release;
        if (status >= 500 && !saveServerErrors) return RecordDecision.Release;
        return RecordDecision.Save;
    }

    /// <summary>The headers that a record keeps, from the headers of a response.</summary>
    /// <param name="headers">The name and the value of each response header.</param>
    /// <param name="saveHeaders">More names to keep, in any case.</param>
    /// <returns>The kept headers, with lower-case names, in the order of the response.</returns>
    public static List<KeyValuePair<string, string>> SavedHeaders(
        IEnumerable<KeyValuePair<string, string>> headers,
        IEnumerable<string>? saveHeaders = null)
    {
        var keep = new HashSet<string>(SavedHeaderNames, StringComparer.OrdinalIgnoreCase);
        if (saveHeaders is not null) keep.UnionWith(saveHeaders);
        keep.ExceptWith(NeverSavedHeaderNames);
        var kept = new List<KeyValuePair<string, string>>();
        foreach (var (name, value) in headers)
            if (keep.Contains(name)) kept.Add(new(name.ToLowerInvariant(), value));
        return kept;
    }

    /// <summary>Whether a record keeps the body of a response.</summary>
    /// <param name="bytes">The size of the body.</param>
    /// <param name="maxResponseBytes">The limit.</param>
    /// <returns><c>true</c> when the body is at the limit or under it.</returns>
    public static bool FitsResponseLimit(long bytes, long maxResponseBytes) => bytes <= maxResponseBytes;

    /// <summary>
    /// The response of a problem: its status, <c>application/problem+json</c>,
    /// <c>Content-Language: en</c>, <c>Retry-After: 1</c> for <c>in-progress</c>, and the JSON body.
    /// </summary>
    /// <param name="name">The problem.</param>
    /// <returns>The response for the middleware to write.</returns>
    public static SavedResponse ProblemResponse(ProblemName name) => ProblemResponses[name];

    /// <summary>The protocol name of a problem, for example <c>missing-key</c>.</summary>
    /// <param name="name">The problem.</param>
    /// <returns>The name in the problem type and in the vectors.</returns>
    public static string ToProtocolName(this ProblemName name) => name switch
    {
        ProblemName.MissingKey => "missing-key",
        ProblemName.InvalidKey => "invalid-key",
        ProblemName.InProgress => "in-progress",
        ProblemName.KeyReused => "key-reused",
        _ => throw new ArgumentOutOfRangeException(nameof(name)),
    };

    private static IdempotencyProblem Problem(ProblemName name, int status, string title, string detail) =>
        new($"{ProblemTypeBase}#{name.ToProtocolName()}", title, status, detail);

    private static SavedResponse BuildProblemResponse(ProblemName name)
    {
        var problem = Problems[name];
        var buffer = new ArrayBufferWriter<byte>();
        // The same bytes as JSON.stringify: no spaces, and \" for a quote.
        using (var writer = new Utf8JsonWriter(buffer, new JsonWriterOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }))
        {
            writer.WriteStartObject();
            writer.WriteString("type", problem.Type);
            writer.WriteString("title", problem.Title);
            writer.WriteNumber("status", problem.Status);
            writer.WriteString("detail", problem.Detail);
            writer.WriteEndObject();
        }
        var headers = new List<KeyValuePair<string, string>>
        {
            new("content-type", "application/problem+json"),
            new("content-language", "en"),
        };
        if (name == ProblemName.InProgress) headers.Add(new("retry-after", "1"));
        return new SavedResponse(problem.Status, headers.AsReadOnly(), buffer.WrittenSpan.ToArray());
    }

    private static bool IsKey(ReadOnlySpan<char> candidate)
    {
        if (candidate.Length is < 16 or > 255) return false;
        foreach (var c in candidate)
        {
            var allowed = c is (>= 'A' and <= 'Z') or (>= 'a' and <= 'z') or (>= '0' and <= '9') or '.' or '_' or ':' or '-';
            if (!allowed) return false;
        }
        return true;
    }

    private static int IndexOf(ReadOnlySpan<byte> haystack, ReadOnlySpan<byte> needle, int from)
    {
        if (from > haystack.Length) return -1;
        var found = haystack[from..].IndexOf(needle);
        return found < 0 ? -1 : found + from;
    }

    internal static string Hex(ReadOnlySpan<byte> bytes) =>
#if NET9_0_OR_GREATER
        Convert.ToHexStringLower(bytes);
#else
        Convert.ToHexString(bytes).ToLowerInvariant();
#endif
}
