using System.Security.Cryptography;

namespace Formwright.Idempotency;

/// <summary>The result of <see cref="IIdempotencyStore.ClaimAsync"/>.</summary>
public abstract record ClaimResult
{
    private ClaimResult()
    {
    }

    /// <summary>The caller owns the record and runs the handler.</summary>
    /// <param name="Token">The token for <c>CompleteAsync</c> and <c>ReleaseAsync</c>.</param>
    public sealed record Claimed(string Token) : ClaimResult;

    /// <summary>Another request runs the handler now.</summary>
    /// <param name="Fingerprint">The fingerprint of the record.</param>
    public sealed record InFlight(string Fingerprint) : ClaimResult;

    /// <summary>A request finished, and the store has its response.</summary>
    /// <param name="Fingerprint">The fingerprint of the record.</param>
    /// <param name="Response">The saved response.</param>
    public sealed record Completed(string Fingerprint, SavedResponse Response) : ClaimResult;
}

/// <summary>
/// The place that keeps the records. <see cref="ClaimAsync"/> is atomic.
/// <see cref="CompleteAsync"/> and <see cref="ReleaseAsync"/> act only on a record in flight
/// with the token of the caller, so a request whose lock expired cannot change a newer one. A
/// record is live until its expiry time, and that time included.
/// </summary>
public interface IIdempotencyStore
{
    /// <summary>
    /// Claims the record of a store key. When there is no live record, it writes an in-flight
    /// record that expires after <paramref name="lockTimeout"/>, and returns its token. Else it
    /// returns the state and the fingerprint of the record, and the response of a completed one.
    /// </summary>
    /// <param name="storeKey">The hashed key of the record.</param>
    /// <param name="fingerprint">The fingerprint of the request.</param>
    /// <param name="lockTimeout">The time until the in-flight record expires.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    Task<ClaimResult> ClaimAsync(string storeKey, string fingerprint, TimeSpan lockTimeout, CancellationToken cancellationToken = default);

    /// <summary>Saves the response of a claimed record. The record expires after <paramref name="ttl"/>.</summary>
    /// <param name="storeKey">The hashed key of the record.</param>
    /// <param name="token">The token of the claim.</param>
    /// <param name="response">The response to replay.</param>
    /// <param name="ttl">The time until the record expires.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    Task CompleteAsync(string storeKey, string token, SavedResponse response, TimeSpan ttl, CancellationToken cancellationToken = default);

    /// <summary>Deletes a claimed record, so that the next request runs the handler.</summary>
    /// <param name="storeKey">The hashed key of the record.</param>
    /// <param name="token">The token of the claim.</param>
    /// <param name="cancellationToken">Cancels the call.</param>
    Task ReleaseAsync(string storeKey, string token, CancellationToken cancellationToken = default);
}

/// <summary>Helpers for the authors of a store.</summary>
public static class StoreTokens
{
    /// <summary>A new random token: 32 lower-case hex characters from a cryptographic random source.</summary>
    /// <returns>The token.</returns>
    public static string New()
    {
        Span<byte> bytes = stackalloc byte[16];
        RandomNumberGenerator.Fill(bytes);
        return IdempotencyProtocol.Hex(bytes);
    }
}
