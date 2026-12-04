package com.joegaudet.formwright.idempotency.spring;

import com.joegaudet.formwright.idempotency.EngineOptions;
import com.joegaudet.formwright.idempotency.IdempotencyEngine;
import com.joegaudet.formwright.idempotency.IdempotencyStore;
import com.joegaudet.formwright.idempotency.MemoryStore;
import com.joegaudet.formwright.idempotency.jdbc.JdbcStore;
import com.joegaudet.formwright.idempotency.redis.RedisStore;
import jakarta.servlet.MultipartConfigElement;
import java.time.Clock;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.AutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.boot.web.servlet.ServletListenerRegistrationBean;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.servlet.DispatcherServlet;

/**
 * The auto-configuration of the middleware in a Spring MVC app: the store, the engine, the two
 * filters and the request listener, from the {@code formwright.idempotency.*} properties.
 */
@AutoConfiguration(afterName = {
    "org.springframework.boot.autoconfigure.data.redis.RedisAutoConfiguration",
    "org.springframework.boot.data.redis.autoconfigure.DataRedisAutoConfiguration",
    "org.springframework.boot.autoconfigure.jdbc.JdbcTemplateAutoConfiguration",
    "org.springframework.boot.jdbc.autoconfigure.JdbcTemplateAutoConfiguration",
    "org.springframework.boot.autoconfigure.web.servlet.MultipartAutoConfiguration",
    "org.springframework.boot.servlet.autoconfigure.MultipartAutoConfiguration"})
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
@ConditionalOnClass(DispatcherServlet.class)
@ConditionalOnProperty(prefix = "formwright.idempotency", name = "enabled", havingValue = "true", matchIfMissing = true)
@EnableConfigurationProperties(IdempotencyProperties.class)
public class IdempotencyAutoConfiguration {

  /** The bean name of the registration of {@link IdempotencyBodyFilter}. */
  public static final String BODY_FILTER_REGISTRATION = "idempotencyBodyFilterRegistration";

  /** The bean name of the registration of {@link IdempotencyFilter}. */
  public static final String FILTER_REGISTRATION = "idempotencyFilterRegistration";

  /** Makes the configuration. Spring calls it. */
  public IdempotencyAutoConfiguration() {}

  /** The Redis store, when the app has Spring Data Redis. */
  @Configuration(proxyBeanMethods = false)
  @ConditionalOnClass(StringRedisTemplate.class)
  @ConditionalOnProperty(prefix = "formwright.idempotency", name = "store", havingValue = "redis")
  static class RedisStoreConfiguration {

    @Bean
    @ConditionalOnMissingBean(IdempotencyStore.class)
    RedisStore idempotencyStore(ObjectProvider<StringRedisTemplate> redis, IdempotencyProperties properties) {
      StringRedisTemplate template = redis.getIfAvailable();
      if (template == null) {
        throw new IllegalStateException("formwright.idempotency.store is redis, but the app has no StringRedisTemplate "
            + "bean. Add spring-boot-starter-data-redis and set spring.data.redis.*.");
      }
      return new RedisStore(template, properties.getRedis().getPrefix());
    }
  }

  /** The JDBC store, when the app has Spring JDBC. */
  @Configuration(proxyBeanMethods = false)
  @ConditionalOnClass(JdbcTemplate.class)
  @ConditionalOnProperty(prefix = "formwright.idempotency", name = "store", havingValue = "jdbc")
  static class JdbcStoreConfiguration {

    @Bean
    @ConditionalOnMissingBean(IdempotencyStore.class)
    JdbcStore idempotencyStore(ObjectProvider<JdbcTemplate> jdbc, IdempotencyProperties properties) {
      JdbcTemplate template = jdbc.getIfAvailable();
      if (template == null) {
        throw new IllegalStateException("formwright.idempotency.store is jdbc, but the app has no JdbcTemplate bean. "
            + "Add spring-boot-starter-jdbc and set spring.datasource.*.");
      }
      return new JdbcStore(template, properties.getJdbc().getTable(), Clock.systemUTC());
    }
  }

  /**
   * The memory store, when the app has no other store.
   *
   * @param properties the properties
   * @return the store
   */
  @Bean
  @ConditionalOnMissingBean(IdempotencyStore.class)
  public IdempotencyStore idempotencyStore(IdempotencyProperties properties) {
    if (properties.getStore() != IdempotencyProperties.StoreType.MEMORY) {
      throw new IllegalStateException("formwright.idempotency.store is "
          + properties.getStore().name().toLowerCase(Locale.ROOT) + ", but the app does not have "
          + (properties.getStore() == IdempotencyProperties.StoreType.REDIS
              ? "Spring Data Redis (StringRedisTemplate)" : "Spring JDBC (JdbcTemplate)")
          + " on the classpath.");
    }
    return new MemoryStore();
  }

  /**
   * The default listener: the SLF4J log.
   *
   * @return the listener
   */
  @Bean
  @ConditionalOnMissingBean(IdempotencyEventListener.class)
  public Slf4jIdempotencyEventListener idempotencyEventListener() {
    return new Slf4jIdempotencyEventListener();
  }

  /**
   * The default user of a request.
   *
   * @param context the context, for its class loader
   * @return the resolver
   */
  @Bean
  @ConditionalOnMissingBean(IdempotencyScopeResolver.class)
  public DefaultIdempotencyScopeResolver idempotencyScopeResolver(ApplicationContext context) {
    return new DefaultIdempotencyScopeResolver(context.getClassLoader());
  }

  /**
   * The engine, with the options from the properties.
   *
   * @param store the store
   * @param properties the properties
   * @param listeners the listeners of the events
   * @return the engine
   */
  @Bean
  @ConditionalOnMissingBean
  public IdempotencyEngine idempotencyEngine(IdempotencyStore store, IdempotencyProperties properties,
      ObjectProvider<IdempotencyEventListener> listeners) {
    List<IdempotencyEventListener> all = listeners.orderedStream().toList();
    EngineOptions.Builder options = EngineOptions.builder(store)
        .methods(properties.getMethods())
        .ttl(properties.getTtl())
        .lockTimeout(properties.getLockTimeout())
        .saveServerErrors(properties.isSaveServerErrors())
        .maxBodyBytes(properties.getMaxBodyBytes().toBytes())
        .maxResponseBytes(properties.getMaxResponseBytes().toBytes())
        .saveHeaders(properties.getSaveHeaders())
        .onEvent(event -> {
          for (IdempotencyEventListener listener : all) {
            listener.onEvent(event);
          }
        });
    List<String> required = properties.getRequired();
    if (required.size() == 1 && ("true".equalsIgnoreCase(required.getFirst())
        || "false".equalsIgnoreCase(required.getFirst()))) {
      options.required(Boolean.parseBoolean(required.getFirst()));
    } else {
      options.requiredPaths(required);
    }
    return new IdempotencyEngine(options.build());
  }

  /**
   * The engine filter, after Spring Security.
   *
   * @param engine the engine
   * @param scope gives the user of a request
   * @param multipart the multipart limits of the app
   * @return the filter
   */
  @Bean
  @ConditionalOnMissingBean
  public IdempotencyFilter idempotencyFilter(IdempotencyEngine engine, IdempotencyScopeResolver scope,
      ObjectProvider<MultipartConfigElement> multipart) {
    return new IdempotencyFilter(engine, scope, multipart.getIfAvailable());
  }

  /**
   * The registration of the body filter, before each other filter.
   *
   * @param engine the engine
   * @param multipart the multipart limits of the app
   * @return the registration
   */
  @Bean(BODY_FILTER_REGISTRATION)
  @ConditionalOnMissingBean(name = BODY_FILTER_REGISTRATION)
  public FilterRegistrationBean<IdempotencyBodyFilter> idempotencyBodyFilterRegistration(IdempotencyEngine engine,
      ObjectProvider<MultipartConfigElement> multipart) {
    FilterRegistrationBean<IdempotencyBodyFilter> registration =
        new FilterRegistrationBean<>(new IdempotencyBodyFilter(engine, multipart.getIfAvailable()));
    registration.setOrder(IdempotencyBodyFilter.DEFAULT_ORDER);
    return registration;
  }

  /**
   * The registration of the engine filter, for the request, async and error dispatches.
   *
   * @param filter the filter
   * @return the registration
   */
  @Bean(FILTER_REGISTRATION)
  @ConditionalOnMissingBean(name = FILTER_REGISTRATION)
  public FilterRegistrationBean<IdempotencyFilter> idempotencyFilterRegistration(IdempotencyFilter filter) {
    FilterRegistrationBean<IdempotencyFilter> registration = new FilterRegistrationBean<>(filter);
    registration.setOrder(IdempotencyFilter.DEFAULT_ORDER);
    registration.setDispatcherTypes(EnumSet.copyOf(IdempotencyFilter.DISPATCHER_TYPES));
    registration.setAsyncSupported(true);
    return registration;
  }

  /**
   * The listener that finishes a claim that no dispatch finished.
   *
   * @param filter the filter
   * @return the registration
   */
  @Bean
  public ServletListenerRegistrationBean<IdempotencyRequestListener> idempotencyRequestListener(
      IdempotencyFilter filter) {
    return new ServletListenerRegistrationBean<>(new IdempotencyRequestListener(filter));
  }
}
