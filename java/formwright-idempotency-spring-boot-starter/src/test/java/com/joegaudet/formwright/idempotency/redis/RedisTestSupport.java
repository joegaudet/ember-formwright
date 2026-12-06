package com.joegaudet.formwright.idempotency.redis;

import java.net.URI;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;

/** Connects the tests to the Redis server of a {@code redis://} URL. */
final class RedisTestSupport {

  private RedisTestSupport() {}

  static LettuceConnectionFactory connectionFactory(String url) {
    URI uri = URI.create(url);
    RedisStandaloneConfiguration configuration =
        new RedisStandaloneConfiguration(uri.getHost(), uri.getPort() < 0 ? 6379 : uri.getPort());
    String path = uri.getPath() == null ? "" : uri.getPath().replace("/", "");
    if (!path.isEmpty()) {
      configuration.setDatabase(Integer.parseInt(path));
    }
    if (uri.getUserInfo() != null) {
      String[] user = uri.getUserInfo().split(":", 2);
      configuration.setPassword(user[user.length - 1]);
    }
    LettuceConnectionFactory factory = new LettuceConnectionFactory(configuration);
    factory.afterPropertiesSet();
    factory.start();
    return factory;
  }
}
