using System.Text;
using System.Text.Json;

namespace Formwright.Idempotency.Tests;

/// <summary>
/// The shared vector files in protocol/vectors. The tests read them from the repository, with
/// no copy, as NFR-1 of the protocol page asks.
/// </summary>
internal static class Vectors
{
    private static readonly Lazy<string> FolderPath = new(FindFolder);

    /// <summary>The folder protocol/vectors of the repository.</summary>
    public static string Folder => FolderPath.Value;

    /// <summary>The root element of one vector file.</summary>
    public static JsonElement Load(string name)
    {
        using var document = JsonDocument.Parse(File.ReadAllText(Path.Combine(Folder, $"{name}.json")));
        return document.RootElement.Clone();
    }

    /// <summary>The cases of an array in a vector file, by name.</summary>
    public static JsonElement Case(string file, string array, string name) =>
        Load(file).GetProperty(array).EnumerateArray().Single(c => c.GetProperty("name").GetString() == name);

    /// <summary>The names of the cases of an array in a vector file.</summary>
    public static TheoryData<string> Names(string file, string array)
    {
        var data = new TheoryData<string>();
        foreach (var c in Load(file).GetProperty(array).EnumerateArray()) data.Add(c.GetProperty("name").GetString()!);
        return data;
    }

    /// <summary>The body of a fingerprint case: <c>body</c> is UTF-8 text, <c>bodyBase64</c> is bytes.</summary>
    public static byte[] BodyOf(JsonElement c) =>
        c.TryGetProperty("bodyBase64", out var base64)
            ? Convert.FromBase64String(base64.GetString()!)
            : Encoding.UTF8.GetBytes(c.TryGetProperty("body", out var body) ? body.GetString() ?? "" : "");

    /// <summary>A string property, or <c>null</c> for a JSON null or no property.</summary>
    public static string? StringOrNull(JsonElement c, string property) =>
        c.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static string FindFolder()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
        {
            var candidate = Path.Combine(directory.FullName, "protocol", "vectors");
            if (File.Exists(Path.Combine(candidate, "keys.json"))) return candidate;
        }
        throw new InvalidOperationException($"No protocol/vectors folder above {AppContext.BaseDirectory}.");
    }
}
