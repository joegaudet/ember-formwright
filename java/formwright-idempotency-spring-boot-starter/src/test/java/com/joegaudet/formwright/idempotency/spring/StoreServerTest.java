package com.joegaudet.formwright.idempotency.spring;

import static com.joegaudet.formwright.idempotency.spring.TestServer.post;
import static org.assertj.core.api.Assertions.assertThat;

import com.joegaudet.formwright.idempotency.IdempotencyStore;
import com.joegaudet.formwright.idempotency.jdbc.JdbcStore;
import com.joegaudet.formwright.idempotency.redis.RedisStore;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.Cursor;
import org.springframework.data.redis.core.ScanOptions;
import org.springframework.data.redis.core.StringRedisTemplate;

/** The app of {@link IdempotencyServerTest} with the JDBC store and with the Redis store. */
class StoreServerTest {

  private static void assertAReplay(TestServer server) throws Exception {
    TestServer.Send send = post("/json/" + UUID.randomUUID()).key(UUID.randomUUID().toString());
    HttpResponse<String> first = server.send(send);
    assertThat(first.statusCode()).isEqualTo(201);
    HttpResponse<String> retry = server.send(send);
    assertThat(retry.body()).isEqualTo(first.body());
    assertThat(retry.headers().firstValue("Idempotent-Replayed")).hasValue("true");
  }

  @Test
  void theJdbcStoreUsesTheTableOfTheFlywayFile() throws Exception {
    try (TestServer server = new TestServer(IdempotencyServerTest.App.class,
        "formwright.idempotency.store=jdbc",
        "spring.flyway.enabled=true",
        "spring.flyway.locations=classpath:db/formwright/flyway/sqlite")) {
      assertThat(server.context().getBean(IdempotencyStore.class)).isInstanceOf(JdbcStore.class);
      assertAReplay(server);
    }
  }

  @Test
  @Tag("redis")
  void theRedisStoreUsesTheRedisOfTheApp() throws Exception {
    String prefix = "fw-idem-java-test:" + UUID.randomUUID() + ":";
    try (TestServer server = new TestServer(IdempotencyServerTest.App.class,
        "formwright.idempotency.store=redis",
        "formwright.idempotency.redis.prefix=" + prefix,
        "spring.data.redis.url=" + System.getenv("FW_IDEM_REDIS_URL"))) {
      assertThat(server.context().getBean(IdempotencyStore.class)).isInstanceOfSatisfying(RedisStore.class,
          store -> assertThat(store.prefix()).isEqualTo(prefix));
      assertAReplay(server);
      StringRedisTemplate redis = server.context().getBean(StringRedisTemplate.class);
      List<String> keys = new ArrayList<>();
      try (Cursor<String> cursor = redis.scan(ScanOptions.scanOptions().match(prefix + "*").build())) {
        cursor.forEachRemaining(keys::add);
      }
      assertThat(keys).hasSize(1);
      redis.delete(keys);
    }
  }
}
