package com.joegaudet.formwright.idempotency;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicLong;

/** A clock that moves only when a test calls {@link #advance(Duration)}. */
public final class FakeClock extends Clock {

  private final AtomicLong millis;

  /** A clock at 4 December 2026, 12:00 UTC. */
  public FakeClock() {
    this(Instant.parse("2026-12-04T12:00:00Z").toEpochMilli());
  }

  /**
   * A clock at a time.
   *
   * @param epochMillis the time in milliseconds since the epoch
   */
  public FakeClock(long epochMillis) {
    this.millis = new AtomicLong(epochMillis);
  }

  /**
   * Moves the clock forward.
   *
   * @param duration the time to add
   */
  public void advance(Duration duration) {
    millis.addAndGet(duration.toMillis());
  }

  @Override
  public long millis() {
    return millis.get();
  }

  @Override
  public Instant instant() {
    return Instant.ofEpochMilli(millis());
  }

  @Override
  public ZoneId getZone() {
    return ZoneOffset.UTC;
  }

  @Override
  public Clock withZone(ZoneId zone) {
    return this;
  }
}
