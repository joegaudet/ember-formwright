namespace Formwright.Idempotency;

/// <summary>
/// A store in the memory of one process. A lock makes each call atomic. Use it for tests and for
/// an app with one process: the records do not survive a restart, and a second process does not
/// see them.
/// </summary>
public sealed class MemoryStore : IIdempotencyStore
{
    private static readonly TimeSpan SweepEvery = TimeSpan.FromSeconds(1);

    private readonly Dictionary<string, Entry> _records = new(StringComparer.Ordinal);
    private readonly object _lock = new();
    private readonly TimeProvider _time;
    private DateTimeOffset _lastSweep;

    /// <summary>A store on the system clock.</summary>
    public MemoryStore()
        : this(TimeProvider.System)
    {
    }

    /// <summary>A store on a clock. Tests pass a fake one.</summary>
    /// <param name="timeProvider">The clock.</param>
    public MemoryStore(TimeProvider timeProvider)
    {
        ArgumentNullException.ThrowIfNull(timeProvider);
        _time = timeProvider;
        _lastSweep = timeProvider.GetUtcNow();
    }

    /// <summary>The number of records, including the expired ones that a sweep did not drop yet.</summary>
    public int Count
    {
        get
        {
            lock (_lock) return _records.Count;
        }
    }

    /// <inheritdoc />
    public Task<ClaimResult> ClaimAsync(string storeKey, string fingerprint, TimeSpan lockTimeout, CancellationToken cancellationToken = default)
    {
        lock (_lock)
        {
            var now = _time.GetUtcNow();
            Sweep(now);
            if (_records.TryGetValue(storeKey, out var entry) && entry.Expires >= now)
            {
                return Task.FromResult<ClaimResult>(entry.Response is null
                    ? new ClaimResult.InFlight(entry.Fingerprint)
                    : new ClaimResult.Completed(entry.Fingerprint, entry.Response));
            }
            var token = StoreTokens.New();
            _records[storeKey] = new Entry(fingerprint, token, null, now + lockTimeout);
            return Task.FromResult<ClaimResult>(new ClaimResult.Claimed(token));
        }
    }

    /// <inheritdoc />
    public Task CompleteAsync(string storeKey, string token, SavedResponse response, TimeSpan ttl, CancellationToken cancellationToken = default)
    {
        var copy = new SavedResponse(response.Status, response.Headers.ToArray(), response.Body.ToArray());
        lock (_lock)
        {
            if (_records.TryGetValue(storeKey, out var entry) && entry.Response is null && entry.Token == token)
                _records[storeKey] = entry with { Response = copy, Expires = _time.GetUtcNow() + ttl };
        }
        return Task.CompletedTask;
    }

    /// <inheritdoc />
    public Task ReleaseAsync(string storeKey, string token, CancellationToken cancellationToken = default)
    {
        lock (_lock)
        {
            if (_records.TryGetValue(storeKey, out var entry) && entry.Response is null && entry.Token == token)
                _records.Remove(storeKey);
        }
        return Task.CompletedTask;
    }

    private void Sweep(DateTimeOffset now)
    {
        if (now - _lastSweep < SweepEvery) return;
        _lastSweep = now;
        foreach (var (key, entry) in _records)
            if (entry.Expires < now) _records.Remove(key);
    }

    // A record in flight has no response. A completed record has one.
    private sealed record Entry(string Fingerprint, string Token, SavedResponse? Response, DateTimeOffset Expires);
}
