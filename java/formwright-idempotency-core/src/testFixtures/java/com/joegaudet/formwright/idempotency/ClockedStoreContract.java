package com.joegaudet.formwright.idempotency;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import org.junit.jupiter.api.Test;

/**
 * The store suite for a store that reads a clock that the test controls. It adds the exact expiry
 * time: a record is live until its expiry, and that time included.
 */
public abstract class ClockedStoreContract extends StoreContract {

  /**
   * The clock of the store.
   *
   * @return the clock
   */
  protected abstract FakeClock clock();

  @Override
  protected void advancePast(Duration duration) {
    clock().advance(duration.plusMillis(1));
  }

  @Test
  void aLockIsLiveAtItsExactExpiryTime() {
    String key = newKey();
    store().claim(key, PRINT, Duration.ofSeconds(60));
    clock().advance(Duration.ofSeconds(60));
    assertThat(store().claim(key, PRINT, Duration.ofSeconds(60))).isEqualTo(new Claim.InFlight(PRINT));
    clock().advance(Duration.ofMillis(1));
    assertThat(store().claim(key, PRINT, Duration.ofSeconds(60))).isInstanceOf(Claim.Claimed.class);
  }

  @Test
  void aRecordIsLiveAtItsExactExpiryTime() {
    String key = newKey();
    Claim claim = store().claim(key, PRINT, Duration.ofSeconds(60));
    store().complete(key, ((Claim.Claimed) claim).token(), response(), Duration.ofHours(24));
    clock().advance(Duration.ofHours(24));
    assertThat(store().claim(key, PRINT, Duration.ofSeconds(60))).isInstanceOf(Claim.Completed.class);
    clock().advance(Duration.ofMillis(1));
    assertThat(store().claim(key, PRINT, Duration.ofSeconds(60))).isInstanceOf(Claim.Claimed.class);
  }
}
