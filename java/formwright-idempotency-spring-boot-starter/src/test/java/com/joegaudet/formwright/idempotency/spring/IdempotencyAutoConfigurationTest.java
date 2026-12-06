package com.joegaudet.formwright.idempotency.spring;

import static org.assertj.core.api.Assertions.assertThat;

import com.joegaudet.formwright.idempotency.Defaults;
import com.joegaudet.formwright.idempotency.EngineOptions;
import com.joegaudet.formwright.idempotency.IdempotencyEngine;
import com.joegaudet.formwright.idempotency.IdempotencyEvent;
import com.joegaudet.formwright.idempotency.IdempotencyStore;
import com.joegaudet.formwright.idempotency.MemoryStore;
import com.joegaudet.formwright.idempotency.jdbc.JdbcStore;
import com.joegaudet.formwright.idempotency.redis.RedisStore;
import jakarta.servlet.DispatcherType;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.FilteredClassLoader;
import org.springframework.boot.test.context.runner.WebApplicationContextRunner;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.boot.web.servlet.ServletListenerRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.web.MockHttpServletRequest;

class IdempotencyAutoConfigurationTest {

  @TempDir
  Path folder;

  private final WebApplicationContextRunner runner = new WebApplicationContextRunner()
      .withConfiguration(AutoConfigurations.of(IdempotencyAutoConfiguration.class));

  @Test
  void theDefaultsAreTheDefaultsOfTheProtocol() {
    runner.run(context -> {
      assertThat(context).hasSingleBean(IdempotencyEngine.class);
      assertThat(context.getBean(IdempotencyStore.class)).isInstanceOf(MemoryStore.class);
      assertThat(context).hasSingleBean(Slf4jIdempotencyEventListener.class);
      assertThat(context).hasSingleBean(DefaultIdempotencyScopeResolver.class);
      EngineOptions options = context.getBean(IdempotencyEngine.class).options();
      assertThat(options.methods()).containsExactlyElementsOf(Defaults.METHODS);
      assertThat(options.required().test("/orders", "POST")).isFalse();
      assertThat(options.ttl()).isEqualTo(Defaults.TTL);
      assertThat(options.lockTimeout()).isEqualTo(Defaults.LOCK_TIMEOUT);
      assertThat(options.saveServerErrors()).isFalse();
      assertThat(options.maxBodyBytes()).isEqualTo(Defaults.MAX_BODY_BYTES);
      assertThat(options.maxResponseBytes()).isEqualTo(Defaults.MAX_RESPONSE_BYTES);
      assertThat(options.saveHeaders()).isEmpty();
    });
  }

  @Test
  void theFiltersRunBeforeAndAfterSpringSecurity() {
    runner.run(context -> {
      FilterRegistrationBean<?> body = context.getBean("idempotencyBodyFilterRegistration", FilterRegistrationBean.class);
      FilterRegistrationBean<?> engine = context.getBean("idempotencyFilterRegistration", FilterRegistrationBean.class);
      assertThat(body.getFilter()).isInstanceOf(IdempotencyBodyFilter.class);
      assertThat(body.getOrder()).isEqualTo(IdempotencyBodyFilter.DEFAULT_ORDER).isLessThan(-100);
      assertThat(engine.getFilter()).isInstanceOf(IdempotencyFilter.class);
      assertThat(engine.getOrder()).isEqualTo(IdempotencyFilter.DEFAULT_ORDER).isGreaterThan(-100)
          .isLessThan(Ordered.LOWEST_PRECEDENCE);
      assertThat(context).hasSingleBean(ServletListenerRegistrationBean.class);
    });
    assertThat(EnumSet.of(DispatcherType.REQUEST, DispatcherType.ASYNC, DispatcherType.ERROR))
        .isEqualTo(IdempotencyFilter.DISPATCHER_TYPES);
  }

  @Test
  void thePropertiesSetTheOptions() {
    runner.withPropertyValues(
        "formwright.idempotency.methods=POST,PATCH,PUT",
        "formwright.idempotency.required=true",
        "formwright.idempotency.ttl=2000ms",
        "formwright.idempotency.lock-timeout=2s",
        "formwright.idempotency.save-server-errors=true",
        "formwright.idempotency.max-body-bytes=2048",
        "formwright.idempotency.max-response-bytes=1KB",
        "formwright.idempotency.save-headers=X-Saved").run(context -> {
          EngineOptions options = context.getBean(IdempotencyEngine.class).options();
          assertThat(options.methods()).containsExactly("POST", "PATCH", "PUT");
          assertThat(options.required().test("/anything", "POST")).isTrue();
          assertThat(options.ttl()).isEqualTo(Duration.ofSeconds(2));
          assertThat(options.lockTimeout()).isEqualTo(Duration.ofSeconds(2));
          assertThat(options.saveServerErrors()).isTrue();
          assertThat(options.maxBodyBytes()).isEqualTo(2048);
          assertThat(options.maxResponseBytes()).isEqualTo(1024);
          assertThat(options.saveHeaders()).containsExactly("X-Saved");
        });
  }

  @Test
  void requiredTakesAListOfPaths() {
    runner.withPropertyValues("formwright.idempotency.required=/payments,/orders").run(context -> {
      EngineOptions options = context.getBean(IdempotencyEngine.class).options();
      assertThat(options.required().test("/payments", "POST")).isTrue();
      assertThat(options.required().test("/orders", "POST")).isTrue();
      assertThat(options.required().test("/refunds", "POST")).isFalse();
    });
    runner.withPropertyValues("formwright.idempotency.required=false").run(context ->
        assertThat(context.getBean(IdempotencyEngine.class).options().required().test("/false", "POST")).isFalse());
  }

  @Test
  void theRedisStoreUsesTheStringRedisTemplateOfTheApp() {
    runner.withUserConfiguration(RedisConfiguration.class)
        .withPropertyValues("formwright.idempotency.store=redis", "formwright.idempotency.redis.prefix=app:")
        .run(context -> assertThat(context.getBean(IdempotencyStore.class)).isInstanceOfSatisfying(RedisStore.class,
            store -> assertThat(store.prefix()).isEqualTo("app:")));
  }

  @Test
  void theRedisStoreNeedsAStringRedisTemplate() {
    runner.withPropertyValues("formwright.idempotency.store=redis").run(context ->
        assertThat(context).getFailure().rootCause().hasMessageContaining("StringRedisTemplate"));
  }

  @Test
  void theJdbcStoreUsesTheJdbcTemplateOfTheApp() {
    DriverManagerDataSource dataSource = new DriverManagerDataSource("jdbc:sqlite:" + folder.resolve("auto.db"));
    runner.withBean(JdbcTemplate.class, () -> new JdbcTemplate(dataSource))
        .withPropertyValues("formwright.idempotency.store=jdbc")
        .run(context -> assertThat(context.getBean(IdempotencyStore.class)).isInstanceOf(JdbcStore.class));
  }

  @Test
  void theJdbcStoreNeedsAJdbcTemplate() {
    runner.withPropertyValues("formwright.idempotency.store=jdbc").run(context ->
        assertThat(context).getFailure().rootCause().hasMessageContaining("JdbcTemplate"));
  }

  @Test
  void aStoreBeanOfTheAppWins() {
    MemoryStore store = new MemoryStore();
    runner.withBean(IdempotencyStore.class, () -> store).withPropertyValues("formwright.idempotency.store=redis")
        .run(context -> assertThat(context.getBean(IdempotencyStore.class)).isSameAs(store));
  }

  @Test
  void theListenersOfTheAppGetEachEventAndReplaceTheLog() {
    List<IdempotencyEvent> first = new ArrayList<>();
    List<IdempotencyEvent> second = new ArrayList<>();
    runner.withBean("first", IdempotencyEventListener.class, () -> first::add)
        .withBean("second", IdempotencyEventListener.class, () -> second::add)
        .run(context -> {
          assertThat(context).doesNotHaveBean(Slf4jIdempotencyEventListener.class);
          IdempotencyEvent event = new IdempotencyEvent(IdempotencyEvent.Type.SAVED, "POST", "/orders", null,
              Duration.ZERO);
          context.getBean(IdempotencyEngine.class).options().onEvent().accept(event);
          assertThat(first).containsExactly(event);
          assertThat(second).containsExactly(event);
        });
  }

  @Test
  void aScopeResolverOfTheAppWins() {
    runner.withBean(IdempotencyScopeResolver.class, () -> request -> request.getHeader("X-User"))
        .run(context -> {
          assertThat(context).doesNotHaveBean(DefaultIdempotencyScopeResolver.class);
          MockHttpServletRequest request = new MockHttpServletRequest();
          request.addHeader("X-User", "alice");
          assertThat(context.getBean(IdempotencyScopeResolver.class).user(request)).isEqualTo("alice");
        });
  }

  @Test
  void enabledFalseTurnsTheStarterOff() {
    runner.withPropertyValues("formwright.idempotency.enabled=false")
        .run(context -> assertThat(context).doesNotHaveBean(IdempotencyEngine.class));
  }

  @Test
  void theStarterWorksWithNoRedisNoJdbcAndNoSpringSecurity() {
    runner.withClassLoader(new FilteredClassLoader("org.springframework.data.redis", "org.springframework.jdbc",
            "org.springframework.security"))
        .run(context -> {
          assertThat(context).hasNotFailed();
          assertThat(context.getBean(IdempotencyStore.class)).isInstanceOf(MemoryStore.class);
          MockHttpServletRequest request = new MockHttpServletRequest();
          request.setUserPrincipal(() -> "carol");
          assertThat(context.getBean(IdempotencyScopeResolver.class).user(request)).isEqualTo("carol");
        });
  }

  @Configuration(proxyBeanMethods = false)
  static class RedisConfiguration {

    @Bean
    LettuceConnectionFactory redisConnectionFactory() {
      return new LettuceConnectionFactory();
    }

    @Bean
    StringRedisTemplate stringRedisTemplate(RedisConnectionFactory factory) {
      return new StringRedisTemplate(factory);
    }
  }
}
