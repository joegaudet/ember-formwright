using System.Buffers;
using System.Text;
using System.Text.Json;

namespace Formwright.Idempotency;

/// <summary>
/// The JSON forms that the Redis store and the SQL store keep: the headers of a response as an
/// array of <c>[name, value]</c> pairs.
/// </summary>
public static class StoreJson
{
    /// <summary>Writes the headers as a JSON array of <c>[name, value]</c> pairs.</summary>
    /// <param name="writer">The writer.</param>
    /// <param name="headers">The headers.</param>
    public static void WriteHeaders(Utf8JsonWriter writer, IEnumerable<KeyValuePair<string, string>> headers)
    {
        ArgumentNullException.ThrowIfNull(writer);
        ArgumentNullException.ThrowIfNull(headers);
        writer.WriteStartArray();
        foreach (var (name, value) in headers)
        {
            writer.WriteStartArray();
            writer.WriteStringValue(name);
            writer.WriteStringValue(value);
            writer.WriteEndArray();
        }
        writer.WriteEndArray();
    }

    /// <summary>The headers as a JSON array of <c>[name, value]</c> pairs.</summary>
    /// <param name="headers">The headers.</param>
    /// <returns>The JSON text, for example <c>[["location","/orders/41"]]</c>.</returns>
    public static string HeadersToJson(IEnumerable<KeyValuePair<string, string>> headers)
    {
        var buffer = new ArrayBufferWriter<byte>();
        using (var writer = new Utf8JsonWriter(buffer)) WriteHeaders(writer, headers);
        return Encoding.UTF8.GetString(buffer.WrittenSpan);
    }

    /// <summary>Reads a JSON array of <c>[name, value]</c> pairs.</summary>
    /// <param name="array">The array.</param>
    /// <returns>The headers, in order.</returns>
    public static IReadOnlyList<KeyValuePair<string, string>> ReadHeaders(JsonElement array)
    {
        var headers = new List<KeyValuePair<string, string>>(array.GetArrayLength());
        foreach (var pair in array.EnumerateArray()) headers.Add(new(pair[0].GetString()!, pair[1].GetString()!));
        return headers.AsReadOnly();
    }

    /// <summary>Reads the JSON text of an array of <c>[name, value]</c> pairs.</summary>
    /// <param name="json">The JSON text.</param>
    /// <returns>The headers, in order.</returns>
    public static IReadOnlyList<KeyValuePair<string, string>> HeadersFromJson(string json)
    {
        using var document = JsonDocument.Parse(json);
        return ReadHeaders(document.RootElement);
    }
}
