using System.Text;
using System.Text.Json;

namespace Formwright.Idempotency.Tests;

// Each pure part of the engine against the shared vectors in protocol/vectors. The engines of
// the other languages load the same files.
public class KeysVectorTests
{
    public static TheoryData<string> Cases => Vectors.Names("keys", "cases");

    [Theory]
    [MemberData(nameof(Cases))]
    public void ParsesTheHeader(string name)
    {
        var c = Vectors.Case("keys", "cases", name);
        var expected = c.GetProperty("expected");
        var actual = IdempotencyProtocol.ParseKey(Vectors.StringOrNull(c, "header"));
        Assert.Equal(expected.GetProperty("result").GetString(), actual.Result.ToString().ToLowerInvariant());
        Assert.Equal(Vectors.StringOrNull(expected, "key"), actual.Key);
    }
}

public class StoreKeyVectorTests
{
    public static TheoryData<string> Scopes => Vectors.Names("store-key", "scopes");
    public static TheoryData<string> StoreKeys => Vectors.Names("store-key", "storeKeys");

    [Theory]
    [MemberData(nameof(Scopes))]
    public void MakesTheScope(string name)
    {
        var c = Vectors.Case("store-key", "scopes", name);
        var actual = IdempotencyProtocol.DefaultScope(Vectors.StringOrNull(c, "user"), Vectors.StringOrNull(c, "authorization"));
        Assert.Equal(c.GetProperty("expected").GetString(), actual);
    }

    [Theory]
    [MemberData(nameof(StoreKeys))]
    public void MakesTheStoreKey(string name)
    {
        var c = Vectors.Case("store-key", "storeKeys", name);
        var expected = c.GetProperty("expected").GetString();
        var actual = IdempotencyProtocol.StoreKey(
            c.GetProperty("scope").GetString()!,
            c.GetProperty("method").GetString()!,
            c.GetProperty("path").GetString()!,
            c.GetProperty("key").GetString()!);
        Assert.Equal(expected, actual);
        Assert.Equal(expected, IdempotencyProtocol.Sha256Hex(c.GetProperty("input").GetString()!));
    }
}

public class FingerprintVectorTests
{
    public static TheoryData<string> Cases => Vectors.Names("fingerprint", "cases");

    [Theory]
    [MemberData(nameof(Cases))]
    public void MakesTheFingerprint(string name)
    {
        var c = Vectors.Case("fingerprint", "cases", name);
        var expected = c.GetProperty("expected");
        var body = Vectors.BodyOf(c);
        var contentType = Vectors.StringOrNull(c, "contentType");
        var actual = IdempotencyProtocol.Fingerprint(c.GetProperty("method").GetString()!, c.GetProperty("target").GetString()!, contentType, body);
        Assert.Equal(expected.GetProperty("fingerprint").GetString(), actual);

        var boundary = IdempotencyProtocol.BoundaryOf(contentType);
        var parts = boundary is null ? null : IdempotencyProtocol.MultipartParts(body, boundary);
        Assert.Equal(expected.GetProperty("canonical").GetString(), parts is null ? "raw" : "multipart");
        if (parts is not null)
        {
            var digests = parts.Select(part => IdempotencyProtocol.Sha256Hex(part.Span)).ToArray();
            var expectedDigests = expected.GetProperty("partDigests").EnumerateArray().Select(d => d.GetString()!).ToArray();
            Assert.Equal(expectedDigests, digests);
        }
    }
}

public class ResponseVectorTests
{
    private static readonly JsonElement Data = Vectors.Load("response");

    public static TheoryData<int, bool, string> Statuses()
    {
        var data = new TheoryData<int, bool, string>();
        foreach (var c in Data.GetProperty("statuses").EnumerateArray())
            data.Add(c.GetProperty("status").GetInt32(), c.GetProperty("saveServerErrors").GetBoolean(), c.GetProperty("expected").GetString()!);
        return data;
    }

    public static TheoryData<string> Headers => Vectors.Names("response", "headers");
    public static TheoryData<string> Bodies => Vectors.Names("response", "bodies");

    [Fact]
    public void TheReplayHeader()
    {
        var expected = Data.GetProperty("replayHeader").EnumerateArray().Select(v => v.GetString()).ToArray();
        Assert.Equal(expected, new[] { IdempotencyProtocol.ReplayedHeader.Key, IdempotencyProtocol.ReplayedHeader.Value });
    }

    [Fact]
    public void TheDefaults()
    {
        var defaults = Data.GetProperty("defaults");
        Assert.Equal(defaults.GetProperty("methods").EnumerateArray().Select(m => m.GetString()), IdempotencyDefaults.Methods);
        Assert.Equal(TimeSpan.FromSeconds(defaults.GetProperty("ttlSeconds").GetInt32()), IdempotencyDefaults.Ttl);
        Assert.Equal(TimeSpan.FromSeconds(defaults.GetProperty("lockTimeoutSeconds").GetInt32()), IdempotencyDefaults.LockTimeout);
        Assert.Equal(defaults.GetProperty("maxBodyBytes").GetInt64(), IdempotencyDefaults.MaxBodyBytes);
        Assert.Equal(defaults.GetProperty("maxResponseBytes").GetInt64(), IdempotencyDefaults.MaxResponseBytes);
        Assert.Equal(Data.GetProperty("savedHeaders").EnumerateArray().Select(h => h.GetString()), IdempotencyProtocol.SavedHeaderNames);
        Assert.Equal(Data.GetProperty("neverSaved").EnumerateArray().Select(h => h.GetString()), IdempotencyProtocol.NeverSavedHeaderNames);
    }

    [Theory]
    [MemberData(nameof(Statuses))]
    public void DecidesBySaveOrRelease(int status, bool saveServerErrors, string expected)
    {
        Assert.Equal(expected, IdempotencyProtocol.SaveDecision(status, saveServerErrors).ToString().ToLowerInvariant());
    }

    [Theory]
    [MemberData(nameof(Headers))]
    public void KeepsTheHeaders(string name)
    {
        var c = Vectors.Case("response", "headers", name);
        var headers = Pairs(c.GetProperty("headers"));
        var saveHeaders = c.GetProperty("saveHeaders").EnumerateArray().Select(h => h.GetString()!).ToArray();
        Assert.Equal(Pairs(c.GetProperty("expected")), IdempotencyProtocol.SavedHeaders(headers, saveHeaders));
    }

    [Theory]
    [MemberData(nameof(Bodies))]
    public void KeepsOrEmptiesTheBody(string name)
    {
        var c = Vectors.Case("response", "bodies", name);
        var fits = IdempotencyProtocol.FitsResponseLimit(c.GetProperty("bodyBytes").GetInt64(), c.GetProperty("maxResponseBytes").GetInt64());
        Assert.Equal(c.GetProperty("expected").GetString(), fits ? "kept" : "empty");
    }

    private static List<KeyValuePair<string, string>> Pairs(JsonElement array) =>
        array.EnumerateArray().Select(p => new KeyValuePair<string, string>(p[0].GetString()!, p[1].GetString()!)).ToList();
}

public class ProblemVectorTests
{
    private static readonly JsonElement Data = Vectors.Load("problems");

    public static TheoryData<string> Problems => Vectors.Names("problems", "problems");

    [Theory]
    [MemberData(nameof(Problems))]
    public void AnswersTheProblem(string name)
    {
        var p = Vectors.Case("problems", "problems", name);
        var problem = Enum.GetValues<ProblemName>().Single(n => n.ToProtocolName() == name);
        var response = IdempotencyProtocol.ProblemResponse(problem);
        Assert.Equal(p.GetProperty("status").GetInt32(), response.Status);

        var expectedHeaders = new Dictionary<string, string>();
        foreach (var header in Data.GetProperty("headers").EnumerateObject()) expectedHeaders[header.Name.ToLowerInvariant()] = header.Value.GetString()!;
        foreach (var header in p.GetProperty("headers").EnumerateObject()) expectedHeaders[header.Name.ToLowerInvariant()] = header.Value.GetString()!;
        Assert.Equal(expectedHeaders, response.Headers.ToDictionary(h => h.Key, h => h.Value));

        using var body = JsonDocument.Parse(response.Body);
        Assert.True(Same(p.GetProperty("body"), body.RootElement), "the body is the problem of problems.json");
    }

    // The same properties with the same values. JsonElement.DeepEquals is not in .NET 8.
    private static bool Same(JsonElement expected, JsonElement actual) =>
        expected.EnumerateObject().Count() == actual.EnumerateObject().Count()
        && expected.EnumerateObject().All(p =>
            actual.TryGetProperty(p.Name, out var value)
            && value.ValueKind == p.Value.ValueKind
            && (value.ValueKind == JsonValueKind.String ? value.GetString() == p.Value.GetString() : value.GetRawText() == p.Value.GetRawText()));

    [Fact]
    public void TheBodyIsCompactJson()
    {
        var body = Encoding.UTF8.GetString(IdempotencyProtocol.ProblemResponse(ProblemName.InvalidKey).Body);
        Assert.StartsWith("{\"type\":\"https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md#invalid-key\",\"title\":", body);
        Assert.Contains("0-9, \\\".\\\", \\\"_\\\"", body);
    }
}
