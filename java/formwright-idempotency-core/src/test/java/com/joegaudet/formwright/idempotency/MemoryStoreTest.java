package com.joegaudet.formwright.idempotency;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;

class MemoryStoreTest extends ClockedStoreContract {

  private final FakeClock clock = new FakeClock();
  private final MemoryStore store = new MemoryStore(clock);

  @Override
  protected IdempotencyStore store() {
    return store;
  }

  @Override
  protected FakeClock clock() {
    return clock;
  }

  @Test
  void theStoreDropsExpiredRecords() {
    for (int i = 0; i < 3; i++) {
      store.claim(newKey(), PRINT, Duration.ofSeconds(1));
    }
    assertThat(store.size()).isEqualTo(3);
    clock.advance(Duration.ofSeconds(2));
    store.claim(newKey(), PRINT, Duration.ofSeconds(1));
    assertThat(store.size()).isEqualTo(1);
  }

  @Test
  void theSavedBodyIsACopy() {
    String key = newKey();
    Claim claim = store.claim(key, PRINT, Duration.ofSeconds(60));
    byte[] body = {1, 2, 3};
    store.complete(key, ((Claim.Claimed) claim).token(), new SavedResponse(201, List.of(), body), Duration.ofHours(1));
    body[0] = 9;
    Claim.Completed completed = (Claim.Completed) store.claim(key, PRINT, Duration.ofSeconds(60));
    assertThat(completed.response().body()).containsExactly(1, 2, 3);
  }
}
