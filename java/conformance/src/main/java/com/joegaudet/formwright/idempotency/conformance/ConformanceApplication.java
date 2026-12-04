package com.joegaudet.formwright.idempotency.conformance;

import com.joegaudet.formwright.idempotency.spring.IdempotencyEventListener;
import com.joegaudet.formwright.idempotency.spring.IdempotencyScopeResolver;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.annotation.Bean;

/**
 * The conformance app on Spring Boot (FR-10 of the protocol), for {@code pnpm conformance}:
 *
 * <pre>
 * FW_IDEM_PROFILE=default java -jar formwright-idempotency-conformance.jar 4341 memory
 * FW_IDEM_REDIS_URL=redis://127.0.0.1:6379 java -jar formwright-idempotency-conformance.jar 4441 redis
 * FW_IDEM_POSTGRES_URL=postgres://postgres:postgres@127.0.0.1:5432/fw_idem_java \
 *   java -jar formwright-idempotency-conformance.jar 4541 sql
 * </pre>
 *
 * <p>The options come from {@code application.yml} and, for the custom profile, {@code
 * application-custom.yml}.
 */
@SpringBootApplication
public class ConformanceApplication {

  private static final String[] DATA_SOURCE_AUTO_CONFIGURATIONS = {
      "org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration",
      "org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration"};

  /**
   * Starts the app.
   *
   * @param args the port, and the store: {@code memory}, {@code redis} or {@code sql}
   */
  public static void main(String[] args) {
    int port = args.length > 0 ? Integer.parseInt(args[0]) : 4341;
    String store = args.length > 1 ? args[1] : "memory";
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put("server.port", port);
    switch (store) {
      case "memory" -> {
        properties.put("formwright.idempotency.store", "memory");
        properties.put("spring.autoconfigure.exclude", String.join(",", DATA_SOURCE_AUTO_CONFIGURATIONS));
      }
      case "redis" -> {
        properties.put("formwright.idempotency.store", "redis");
        properties.put("spring.data.redis.url", variable("FW_IDEM_REDIS_URL"));
        properties.put("spring.autoconfigure.exclude", String.join(",", DATA_SOURCE_AUTO_CONFIGURATIONS));
      }
      case "sql" -> {
        properties.put("formwright.idempotency.store", "jdbc");
        URI url = URI.create(variable("FW_IDEM_POSTGRES_URL"));
        String[] user = url.getUserInfo() == null ? new String[0] : url.getUserInfo().split(":", 2);
        properties.put("spring.datasource.url", "jdbc:postgresql://" + url.getHost() + ":"
            + (url.getPort() < 0 ? 5432 : url.getPort()) + url.getPath());
        properties.put("spring.datasource.username", user.length > 0 ? user[0] : "");
        properties.put("spring.datasource.password", user.length > 1 ? user[1] : "");
      }
      default -> throw new IllegalArgumentException("The store must be memory, redis or sql, not " + store);
    }
    new SpringApplicationBuilder(ConformanceApplication.class)
        .profiles(profile(System.getenv("FW_IDEM_PROFILE")))
        .properties(properties)
        .run(args);
  }

  /**
   * The profile from {@code FW_IDEM_PROFILE}.
   *
   * @param value the value of the variable
   * @return {@code default} or {@code custom}
   */
  static String profile(String value) {
    if (value == null || value.isEmpty() || value.equals("default")) {
      return "default";
    }
    if (value.equals("custom")) {
      return "custom";
    }
    throw new IllegalArgumentException("FW_IDEM_PROFILE must be default or custom, not " + value);
  }

  private static String variable(String name) {
    String value = System.getenv(name);
    if (value == null || value.isEmpty()) {
      throw new IllegalStateException("Set " + name);
    }
    return value;
  }

  /**
   * The scope hook of each conformance app: the {@code X-User} header is the user.
   *
   * @return the resolver
   */
  @Bean
  IdempotencyScopeResolver idempotencyScopeResolver() {
    return request -> request.getHeader("X-User");
  }

  /**
   * No log line for the events, as in the other conformance apps.
   *
   * @return the listener
   */
  @Bean
  IdempotencyEventListener idempotencyEventListener() {
    return event -> { };
  }
}
