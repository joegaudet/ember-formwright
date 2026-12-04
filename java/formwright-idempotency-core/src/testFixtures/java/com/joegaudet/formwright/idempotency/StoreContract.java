package com.joegaudet.formwright.idempotency;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;

/**
 * The store suite of FR-8: each store passes the same cases. A subclass gives a new store for each
 * test and a way to let time pass. A store with a fake clock extends {@link ClockedStoreContract},
 * which also tests the exact expiry time.
 */
public abstract class StoreContract {

  /** A fingerprint of a request. */
  protected static final String PRINT = "dfcbaa11d2aba8a1a4010867a7293dee95d4277783805ba71c69a625325ec8bb";

  /** The fingerprint of another request. */
  protected static final String OTHER_PRINT = "1706d78471787ce4bc69782bfaa32bf00022704192ee45523d69737a45467423";

  /**
   * The store under test. Each call in one test gives the same store, with no records.
   *
   * @return the store
   */
  protected abstract IdempotencyStore store();

  /**
   * Lets more than a duration pass, so that a record with that lifetime expires.
   *
   * @param duration the lifetime of the record
   * @throws InterruptedException when a sleep stops
   */
  protected abstract void advancePast(Duration duration) throws InterruptedException;

  /**
   * The lock timeout and the ttl of the tests. A store with a real clock gives a time that a test
   * can sleep.
   *
   * @return the time
   */
  protected Duration unit() {
    return Duration.ofSeconds(60);
  }

  /**
   * A new store key: 64 hex characters, as the engine makes them.
   *
   * @return the key
   */
  protected static String newKey() {
    return Hashing.sha256Hex(UUID.randomUUID().toString());
  }

  /**
   * A response with each kind of value that a store keeps.
   *
   * @return the response
   */
  protected static SavedResponse response() {
    byte[] body = new byte[256];
    for (int i = 0; i < body.length; i++) {
      body[i] = (byte) i;
    }
    return new SavedResponse(201, List.of(
        new Header("content-type", "application/json"),
        new Header("location", "/orders/41"),
        new Header("link", "</a>; rel=\"next\""),
        new Header("link", "</b>; rel=\"prev\""),
        new Header("x-note", "café ☕")), body);
  }

  private String claim(String key) {
    Claim claim = store().claim(key, PRINT, unit());
    assertThat(claim).isInstanceOf(Claim.Claimed.class);
    return ((Claim.Claimed) claim).token();
  }

  @Test
  void theFirstClaimWinsAndASecondClaimSeesTheRecordInFlight() {
    String key = newKey();
    Claim first = store().claim(key, PRINT, unit());
    assertThat(first).isInstanceOf(Claim.Claimed.class);
    assertThat(((Claim.Claimed) first).token()).isNotBlank();
    assertThat(store().claim(key, OTHER_PRINT, unit())).isEqualTo(new Claim.InFlight(PRINT));
  }

  @Test
  void aCompletedRecordGivesItsResponseAndItsFingerprint() {
    String key = newKey();
    String token = claim(key);
    store().complete(key, token, response(), unit());
    assertThat(store().claim(key, OTHER_PRINT, unit())).isEqualTo(new Claim.Completed(PRINT, response()));
  }

  @Test
  void aCompletedRecordKeepsAnEmptyBodyAndNoHeaders() {
    String key = newKey();
    String token = claim(key);
    SavedResponse empty = new SavedResponse(204, List.of(), new byte[0]);
    store().complete(key, token, empty, unit());
    assertThat(store().claim(key, PRINT, unit())).isEqualTo(new Claim.Completed(PRINT, empty));
  }

  @Test
  void aReleaseLetsTheNextRequestClaimTheKey() {
    String key = newKey();
    String token = claim(key);
    store().release(key, token);
    assertThat(store().claim(key, OTHER_PRINT, unit())).isInstanceOf(Claim.Claimed.class);
    assertThat(store().claim(key, PRINT, unit())).isEqualTo(new Claim.InFlight(OTHER_PRINT));
  }

  @Test
  void aCompletedRecordIgnoresAReleaseAndASecondComplete() {
    String key = newKey();
    String token = claim(key);
    store().complete(key, token, response(), unit());
    store().release(key, token);
    store().complete(key, token, new SavedResponse(500, List.of(), new byte[0]), unit());
    assertThat(store().claim(key, PRINT, unit())).isEqualTo(new Claim.Completed(PRINT, response()));
  }

  @Test
  void aWrongTokenCannotCompleteOrRelease() {
    String key = newKey();
    claim(key);
    store().complete(key, "not-the-token", response(), unit());
    store().release(key, "not-the-token");
    assertThat(store().claim(key, PRINT, unit())).isEqualTo(new Claim.InFlight(PRINT));
  }

  @Test
  void aCompleteOrAReleaseOfNoRecordDoesNothing() {
    String key = newKey();
    store().complete(key, "no-token", response(), unit());
    store().release(key, "no-token");
    assertThat(store().claim(key, PRINT, unit())).isInstanceOf(Claim.Claimed.class);
  }

  @Test
  void aLockExpiresAfterTheLockTimeout() throws InterruptedException {
    String key = newKey();
    claim(key);
    advancePast(unit());
    assertThat(store().claim(key, OTHER_PRINT, unit())).isInstanceOf(Claim.Claimed.class);
  }

  @Test
  void aRecordExpiresAfterTheTtl() throws InterruptedException {
    String key = newKey();
    String token = store().claim(key, PRINT, unit().multipliedBy(4)) instanceof Claim.Claimed claimed
        ? claimed.token() : null;
    store().complete(key, token, response(), unit());
    assertThat(store().claim(key, PRINT, unit())).isInstanceOf(Claim.Completed.class);
    advancePast(unit());
    assertThat(store().claim(key, PRINT, unit())).isInstanceOf(Claim.Claimed.class);
  }

  @Test
  void anOldTokenCannotCompleteOrReleaseANewerClaim() throws InterruptedException {
    String key = newKey();
    String old = claim(key);
    advancePast(unit());
    Claim newer = store().claim(key, OTHER_PRINT, unit().multipliedBy(4));
    assertThat(newer).isInstanceOf(Claim.Claimed.class);
    store().complete(key, old, response(), unit());
    store().release(key, old);
    assertThat(store().claim(key, PRINT, unit())).isEqualTo(new Claim.InFlight(OTHER_PRINT));
    store().complete(key, ((Claim.Claimed) newer).token(), response(), unit().multipliedBy(4));
    assertThat(store().claim(key, PRINT, unit())).isEqualTo(new Claim.Completed(OTHER_PRINT, response()));
  }

  @Test
  void fiftyConcurrentClaimsOfOneKeyGiveExactlyOneClaimed() throws Exception {
    String key = newKey();
    int threads = 50;
    CountDownLatch ready = new CountDownLatch(threads);
    CountDownLatch start = new CountDownLatch(1);
    List<Callable<Claim>> tasks = new ArrayList<>();
    for (int i = 0; i < threads; i++) {
      tasks.add(() -> {
        ready.countDown();
        start.await();
        return store().claim(key, PRINT, unit().multipliedBy(4));
      });
    }
    List<Claim> claims = new ArrayList<>();
    try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
      List<Future<Claim>> futures = new ArrayList<>();
      for (Callable<Claim> task : tasks) {
        futures.add(pool.submit(task));
      }
      ready.await();
      start.countDown();
      for (Future<Claim> future : futures) {
        claims.add(future.get());
      }
    }
    assertThat(claims.stream().filter(Claim.Claimed.class::isInstance)).hasSize(1);
    assertThat(claims.stream().filter(c -> c.equals(new Claim.InFlight(PRINT)))).hasSize(threads - 1);
  }
}
