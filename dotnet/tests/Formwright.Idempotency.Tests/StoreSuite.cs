using System.Text;
using Microsoft.Extensions.Time.Testing;

namespace Formwright.Idempotency.Tests;

/// <summary>A store for one test.</summary>
/// <param name="Store">A new store with no records for the keys of the test.</param>
/// <param name="Peer">A second store on the same data, as in a second process.</param>
/// <param name="Clock">The fake clock of the two stores, or <c>null</c> for a store that uses its own clock (Redis).</param>
public sealed record StoreUnderTest(IIdempotencyStore Store, IIdempotencyStore Peer, FakeTimeProvider? Clock);

/// <summary>
/// The store contract (FR-8 of the protocol page, FR-14 of the plan). Each store runs the same
/// cases: the memory store, the Redis store and the EF Core store on SQLite and on Postgres.
/// </summary>
public abstract class StoreSuite
{
    private static readonly TimeSpan Minute = TimeSpan.FromMinutes(1);

    private static readonly SavedResponse Response = new(
        201,
        [new("content-type", "application/json"), new("location", "/orders/41"), new("link", "</a>; rel=\"next\""), new("link", "</b>; rel=\"prev\"")],
        Encoding.UTF8.GetBytes("{\"id\":41,\"note\":\"café\"}"));

    /// <summary>The cancellation of the test.</summary>
    protected static CancellationToken Ct => TestContext.Current.CancellationToken;

    /// <summary>Opens the store for one test.</summary>
    protected abstract Task<StoreUnderTest> OpenAsync();

    /// <summary>A new store key: 64 hex characters, as the engine makes them.</summary>
    protected static string NewKey() => IdempotencyProtocol.Sha256Hex(Guid.NewGuid().ToString());

    private static readonly string Print = IdempotencyProtocol.Sha256Hex("print");
    private static readonly string OtherPrint = IdempotencyProtocol.Sha256Hex("other print");

    [Fact]
    public async Task TheFirstClaimWinsAndASecondClaimSeesTheRecordInFlight()
    {
        var s = await OpenAsync();
        var key = NewKey();
        Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
        Assert.Equal(new ClaimResult.InFlight(Print), await s.Store.ClaimAsync(key, Print, Minute, Ct));
        Assert.Equal(new ClaimResult.InFlight(Print), await s.Peer.ClaimAsync(key, OtherPrint, Minute, Ct));
    }

    [Fact]
    public async Task EachClaimGetsANewToken()
    {
        var s = await OpenAsync();
        var one = Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(NewKey(), Print, Minute, Ct));
        var two = Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(NewKey(), Print, Minute, Ct));
        Assert.NotEqual(one.Token, two.Token);
        Assert.InRange(one.Token.Length, 16, 64);
    }

    [Fact]
    public async Task ACompletedRecordGivesItsResponseAndItsFingerprint()
    {
        var s = await OpenAsync();
        var key = NewKey();
        var claim = Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
        await s.Store.CompleteAsync(key, claim.Token, Response, Minute, Ct);

        var completed = Assert.IsType<ClaimResult.Completed>(await s.Peer.ClaimAsync(key, OtherPrint, Minute, Ct));
        Assert.Equal(Print, completed.Fingerprint);
        AssertSame(Response, completed.Response);
    }

    [Fact]
    public async Task ARecordKeepsAnEmptyBodyAndBinaryBytes()
    {
        var s = await OpenAsync();
        var empty = new SavedResponse(204, [], []);
        var binary = new SavedResponse(200, [new("content-type", "application/octet-stream")], [0, 255, 1, 254, 0x0d, 0x0a, 0]);
        foreach (var response in new[] { empty, binary })
        {
            var key = NewKey();
            var claim = Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
            await s.Store.CompleteAsync(key, claim.Token, response, Minute, Ct);
            AssertSame(response, Assert.IsType<ClaimResult.Completed>(await s.Store.ClaimAsync(key, Print, Minute, Ct)).Response);
        }
    }

    [Fact]
    public async Task AReleaseLetsTheNextRequestClaimTheKey()
    {
        var s = await OpenAsync();
        var key = NewKey();
        var claim = Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
        await s.Store.ReleaseAsync(key, claim.Token, Ct);
        Assert.IsType<ClaimResult.Claimed>(await s.Peer.ClaimAsync(key, OtherPrint, Minute, Ct));
    }

    [Fact]
    public async Task AWrongTokenCannotCompleteOrRelease()
    {
        var s = await OpenAsync();
        var key = NewKey();
        Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
        await s.Store.CompleteAsync(key, "not-the-token", Response, Minute, Ct);
        await s.Store.ReleaseAsync(key, "not-the-token", Ct);
        Assert.Equal(new ClaimResult.InFlight(Print), await s.Store.ClaimAsync(key, Print, Minute, Ct));
    }

    [Fact]
    public async Task ACompletedRecordCannotBeReleasedOrCompletedAgain()
    {
        var s = await OpenAsync();
        var key = NewKey();
        var claim = Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
        await s.Store.CompleteAsync(key, claim.Token, Response, Minute, Ct);
        await s.Store.ReleaseAsync(key, claim.Token, Ct);
        await s.Store.CompleteAsync(key, claim.Token, new SavedResponse(500, [], []), Minute, Ct);
        AssertSame(Response, Assert.IsType<ClaimResult.Completed>(await s.Store.ClaimAsync(key, Print, Minute, Ct)).Response);
    }

    [Fact]
    public async Task ALockExpiresAfterTheLockTimeout()
    {
        var s = await OpenAsync();
        var key = NewKey();
        var lockTimeout = s.Clock is null ? TimeSpan.FromMilliseconds(400) : Minute;
        Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, lockTimeout, Ct));
        if (s.Clock is null)
        {
            Assert.IsType<ClaimResult.InFlight>(await s.Store.ClaimAsync(key, Print, lockTimeout, Ct));
            await Task.Delay(lockTimeout + TimeSpan.FromMilliseconds(400), Ct);
        }
        else
        {
            // A record is live until its expiry time, and that time included.
            s.Clock.Advance(lockTimeout);
            Assert.IsType<ClaimResult.InFlight>(await s.Store.ClaimAsync(key, Print, lockTimeout, Ct));
            s.Clock.Advance(TimeSpan.FromMilliseconds(1));
        }
        Assert.IsType<ClaimResult.Claimed>(await s.Peer.ClaimAsync(key, Print, lockTimeout, Ct));
    }

    [Fact]
    public async Task ARecordExpiresAfterTheTtl()
    {
        var s = await OpenAsync();
        var key = NewKey();
        var ttl = s.Clock is null ? TimeSpan.FromMilliseconds(400) : TimeSpan.FromHours(24);
        var claim = Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
        await s.Store.CompleteAsync(key, claim.Token, Response, ttl, Ct);
        if (s.Clock is null)
        {
            Assert.IsType<ClaimResult.Completed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
            await Task.Delay(ttl + TimeSpan.FromMilliseconds(400), Ct);
        }
        else
        {
            s.Clock.Advance(ttl);
            Assert.IsType<ClaimResult.Completed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
            s.Clock.Advance(TimeSpan.FromMilliseconds(1));
        }
        Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, Minute, Ct));
    }

    [Fact]
    public async Task AnOldTokenCannotCompleteOrReleaseANewerClaim()
    {
        var s = await OpenAsync();
        var key = NewKey();
        var lockTimeout = s.Clock is null ? TimeSpan.FromMilliseconds(300) : TimeSpan.FromSeconds(1);
        var old = Assert.IsType<ClaimResult.Claimed>(await s.Store.ClaimAsync(key, Print, lockTimeout, Ct));
        if (s.Clock is null) await Task.Delay(lockTimeout + TimeSpan.FromMilliseconds(300), Ct);
        else s.Clock.Advance(lockTimeout + TimeSpan.FromMilliseconds(1));

        Assert.IsType<ClaimResult.Claimed>(await s.Peer.ClaimAsync(key, OtherPrint, Minute, Ct));
        await s.Store.CompleteAsync(key, old.Token, Response, Minute, Ct);
        await s.Store.ReleaseAsync(key, old.Token, Ct);
        Assert.Equal(new ClaimResult.InFlight(OtherPrint), await s.Store.ClaimAsync(key, Print, Minute, Ct));
    }

    [Fact]
    public async Task FiftyConcurrentClaimsOfOneKeyGiveExactlyOneClaim()
    {
        var s = await OpenAsync();
        var key = NewKey();
        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var claims = Enumerable.Range(0, 50).Select(i => Task.Run(async () =>
        {
            await gate.Task;
            return await (i % 2 == 0 ? s.Store : s.Peer).ClaimAsync(key, Print, Minute, Ct);
        }, Ct)).ToArray();
        gate.SetResult();
        var results = await Task.WhenAll(claims);
        Assert.Single(results.OfType<ClaimResult.Claimed>());
        Assert.Equal(49, results.OfType<ClaimResult.InFlight>().Count());
    }

    private static void AssertSame(SavedResponse expected, SavedResponse actual)
    {
        Assert.Equal(expected.Status, actual.Status);
        Assert.Equal(expected.Headers, actual.Headers);
        Assert.Equal(expected.Body, actual.Body);
    }
}

public class MemoryStoreTests : StoreSuite
{
    protected override Task<StoreUnderTest> OpenAsync()
    {
        var clock = new FakeTimeProvider();
        var store = new MemoryStore(clock);
        return Task.FromResult(new StoreUnderTest(store, store, clock));
    }

    [Fact]
    public async Task TheStoreDropsExpiredRecords()
    {
        var clock = new FakeTimeProvider();
        var store = new MemoryStore(clock);
        for (var i = 0; i < 10; i++) await store.ClaimAsync($"k{i}", "fp", TimeSpan.FromSeconds(1), Ct);
        Assert.Equal(10, store.Count);
        clock.Advance(TimeSpan.FromMinutes(1));
        await store.ClaimAsync("fresh", "fp", TimeSpan.FromSeconds(1), Ct);
        Assert.Equal(1, store.Count);
    }

    [Fact]
    public async Task TheSavedBodyIsACopy()
    {
        var store = new MemoryStore();
        var claim = Assert.IsType<ClaimResult.Claimed>(await store.ClaimAsync("k", "fp", TimeSpan.FromMinutes(1), Ct));
        var body = "abc"u8.ToArray();
        await store.CompleteAsync("k", claim.Token, new SavedResponse(200, [], body), TimeSpan.FromMinutes(1), Ct);
        body[0] = 0;
        var again = Assert.IsType<ClaimResult.Completed>(await store.ClaimAsync("k", "fp", TimeSpan.FromMinutes(1), Ct));
        Assert.Equal("abc", Encoding.UTF8.GetString(again.Response.Body));
    }
}
