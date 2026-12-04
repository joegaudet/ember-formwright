package com.joegaudet.formwright.idempotency.redis;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import com.joegaudet.formwright.idempotency.Claim;
import com.joegaudet.formwright.idempotency.Header;
import com.joegaudet.formwright.idempotency.IdempotencyStore;
import com.joegaudet.formwright.idempotency.Json;
import com.joegaudet.formwright.idempotency.SavedResponse;
import com.joegaudet.formwright.idempotency.StoreContract;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.Cursor;
import org.springframework.data.redis.core.ScanOptions;
import org.springframework.data.redis.core.StringRedisTemplate;

/**
 * The store suite on the Redis server of {@code FW_IDEM_REDIS_URL}. Each test uses its own key
 * prefix and deletes its keys.
 */
@Tag("redis")
class RedisStoreTest extends StoreContract {

  private static LettuceConnectionFactory factory;
  private static StringRedisTemplate redis;

  private final String prefix = "fw-idem-java-test:" + UUID.randomUUID() + ":";
  private final RedisStore store = new RedisStore(redis, prefix);

  @BeforeAll
  static void connect() {
    factory = RedisTestSupport.connectionFactory(System.getenv("FW_IDEM_REDIS_URL"));
    redis = new StringRedisTemplate(factory);
  }

  @AfterAll
  static void disconnect() {
    factory.destroy();
  }

  @AfterEach
  void deleteKeys() {
    List<String> keys = new ArrayList<>();
    try (Cursor<String> cursor = redis.scan(ScanOptions.scanOptions().match(prefix + "*").count(1_000).build())) {
      cursor.forEachRemaining(keys::add);
    }
    if (!keys.isEmpty()) {
      redis.delete(keys);
    }
  }

  @Override
  protected IdempotencyStore store() {
    return store;
  }

  @Override
  protected Duration unit() {
    return Duration.ofMillis(300);
  }

  @Override
  protected void advancePast(Duration duration) throws InterruptedException {
    Thread.sleep(duration.toMillis() + 150);
  }

  @Test
  void anInFlightRecordIsTheSharedJsonShapeWithTheLockTimeout() {
    String key = newKey();
    Claim.Claimed claimed = (Claim.Claimed) store.claim(key, PRINT, Duration.ofSeconds(60));
    Map<String, Object> expected = new LinkedHashMap<>();
    expected.put("v", 1L);
    expected.put("state", "in-flight");
    expected.put("fingerprint", PRINT);
    expected.put("token", claimed.token());
    assertThat(Json.parse(redis.opsForValue().get(prefix + key)))
        .isEqualTo(expected);
    assertThat(redis.getExpire(prefix + key)).isBetween(58L, 60L);
  }

  @Test
  void aCompletedRecordIsTheSharedJsonShapeWithTheTtl() {
    String key = newKey();
    Claim.Claimed claimed = (Claim.Claimed) store.claim(key, PRINT, Duration.ofSeconds(60));
    store.complete(key, claimed.token(), new SavedResponse(201,
        List.of(new Header("location", "/orders/41")), "{}".getBytes(UTF_8)),
        Duration.ofHours(24));
    assertThat(redis.opsForValue().get(prefix + key)).isEqualTo(
        "{\"v\":1,\"state\":\"completed\",\"fingerprint\":\"" + PRINT + "\",\"token\":\"" + claimed.token()
            + "\",\"response\":{\"status\":201,\"headers\":[[\"location\",\"/orders/41\"]],\"body\":\"e30=\"}}");
    assertThat(redis.getExpire(prefix + key)).isBetween(86_398L, 86_400L);
  }

  @Test
  void aRecordThatAnotherLanguageWroteIsRead() {
    String key = newKey();
    redis.opsForValue().set(prefix + key, "{ \"state\": \"completed\", \"v\": 1, \"token\": \"t\","
        + " \"response\": { \"body\": \"e30=\", \"headers\": [ [\"etag\", \"\\\"1\\\"\"] ], \"status\": 200 },"
        + " \"fingerprint\": \"" + PRINT + "\" }", Duration.ofSeconds(10));
    assertThat(store.claim(key, OTHER_PRINT, unit())).isEqualTo(new Claim.Completed(PRINT,
        new SavedResponse(200, List.of(new Header("etag", "\"1\"")), "{}".getBytes(UTF_8))));
  }

  @Test
  void theDefaultPrefixIsIdempotency() {
    assertThat(RedisStore.DEFAULT_PREFIX).isEqualTo("idempotency:");
  }
}
