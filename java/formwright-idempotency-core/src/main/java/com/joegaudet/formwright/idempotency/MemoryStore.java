package com.joegaudet.formwright.idempotency;

import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * A store in the memory of one process. A claim is atomic, because {@link
 * ConcurrentHashMap#compute} reads and writes a key in one step. Use it for tests and for an app
 * with one process.
 */
public final class MemoryStore implements IdempotencyStore {

  private static final long SWEEP_EVERY_MILLIS = 1_000;

  private record Entry(boolean inFlight, String fingerprint, String token, SavedResponse response, long expires) {}

  private final ConcurrentHashMap<String, Entry> records = new ConcurrentHashMap<>();
  private final Clock clock;
  private final AtomicLong lastSweep;

  /** A store with the system clock. */
  public MemoryStore() {
    this(Clock.systemUTC());
  }

  /**
   * A store with a clock. Tests pass a fake one.
   *
   * @param clock the clock
   */
  public MemoryStore(Clock clock) {
    this.clock = clock;
    this.lastSweep = new AtomicLong(clock.millis());
  }

  /**
   * The number of records, including the expired ones that a sweep did not drop yet.
   *
   * @return the number
   */
  public int size() {
    return records.size();
  }

  @Override
  public Claim claim(String storeKey, String fingerprint, Duration lockTimeout) {
    long now = clock.millis();
    sweep(now);
    Claim[] result = new Claim[1];
    records.compute(storeKey, (key, entry) -> {
      if (entry != null && entry.expires() >= now) {
        result[0] = entry.inFlight()
            ? new Claim.InFlight(entry.fingerprint())
            : new Claim.Completed(entry.fingerprint(), entry.response());
        return entry;
      }
      String token = UUID.randomUUID().toString();
      result[0] = new Claim.Claimed(token);
      return new Entry(true, fingerprint, token, null, now + lockTimeout.toMillis());
    });
    return result[0];
  }

  @Override
  public void complete(String storeKey, String token, SavedResponse response, Duration ttl) {
    records.computeIfPresent(storeKey, (key, entry) -> entry.inFlight() && entry.token().equals(token)
        ? new Entry(false, entry.fingerprint(), null, response, clock.millis() + ttl.toMillis())
        : entry);
  }

  @Override
  public void release(String storeKey, String token) {
    records.computeIfPresent(storeKey, (key, entry) -> entry.inFlight() && entry.token().equals(token) ? null : entry);
  }

  private void sweep(long now) {
    long last = lastSweep.get();
    if (now - last < SWEEP_EVERY_MILLIS || !lastSweep.compareAndSet(last, now)) {
      return;
    }
    records.entrySet().removeIf(entry -> entry.getValue().expires() < now);
  }
}
