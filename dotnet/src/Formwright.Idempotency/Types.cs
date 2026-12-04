namespace Formwright.Idempotency;

/// <summary>The kind of a <see cref="KeyResult"/>.</summary>
public enum KeyResultKind
{
    /// <summary>The header has a key in the published format.</summary>
    Valid,

    /// <summary>The request has no header, or an empty value.</summary>
    Missing,

    /// <summary>The value is not in the published format.</summary>
    Invalid,
}

/// <summary>The result of <see cref="IdempotencyProtocol.ParseKey"/>.</summary>
/// <param name="Result">Valid, missing or invalid.</param>
/// <param name="Key">The key, for a valid result only.</param>
public sealed record KeyResult(KeyResultKind Result, string? Key = null)
{
    /// <summary>No key.</summary>
    public static readonly KeyResult Missing = new(KeyResultKind.Missing);

    /// <summary>A key out of the format.</summary>
    public static readonly KeyResult Invalid = new(KeyResultKind.Invalid);
}

/// <summary>What the middleware does with a record after the handler.</summary>
public enum RecordDecision
{
    /// <summary>Complete the record with the response.</summary>
    Save,

    /// <summary>Delete the record, so that a retry runs the handler again.</summary>
    Release,
}

/// <summary>A problem of the protocol.</summary>
public enum ProblemName
{
    /// <summary>400: a required route got no key.</summary>
    MissingKey,

    /// <summary>400: the key is not in the published format.</summary>
    InvalidKey,

    /// <summary>409: the first request with the key still runs.</summary>
    InProgress,

    /// <summary>422: the key was used with another request.</summary>
    KeyReused,
}

/// <summary>An RFC 9457 problem body.</summary>
/// <param name="Type">A link to the guide section of the problem.</param>
/// <param name="Title">The title of the draft example.</param>
/// <param name="Status">The HTTP status.</param>
/// <param name="Detail">The detail of the draft example.</param>
public sealed record IdempotencyProblem(string Type, string Title, int Status, string Detail);

/// <summary>A response as the store keeps it and as the middleware replays it.</summary>
/// <param name="Status">The HTTP status.</param>
/// <param name="Headers">The kept headers: lower-case names, in the order of the response.</param>
/// <param name="Body">The body. It is empty when the response was over <c>MaxResponseBytes</c>.</param>
public sealed record SavedResponse(int Status, IReadOnlyList<KeyValuePair<string, string>> Headers, byte[] Body);
