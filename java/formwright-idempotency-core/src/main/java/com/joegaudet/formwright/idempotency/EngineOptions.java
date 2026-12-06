package com.joegaudet.formwright.idempotency;

import java.time.Duration;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.function.BiPredicate;
import java.util.function.Consumer;

/**
 * The options of an {@link IdempotencyEngine}. Only the store has no default. Make them with
 * {@link #builder(IdempotencyStore)}.
 *
 * @param store the place that keeps the records
 * @param methods the methods to protect, in upper case. The default is POST and PATCH.
 * @param required refuses a request with no key when it gives {@code true} for the path and the
 *     method. The default is {@code false} for each route.
 * @param ttl how long a completed record stays. The default is 24 hours.
 * @param lockTimeout how long an in-flight record stays. The default is 60 seconds.
 * @param saveServerErrors save a 5xx response too. The default is {@code false}.
 * @param maxBodyBytes a bigger request body passes with no protection. The default is 10 MiB.
 * @param maxResponseBytes a bigger response is replayed with an empty body. The default is 1 MiB.
 * @param saveHeaders more response headers to keep
 * @param onEvent gets each event. The default writes a warning for {@code too-large} and {@code
 *     anonymous-scope}, and nothing for the other events.
 */
public record EngineOptions(
    IdempotencyStore store,
    List<String> methods,
    BiPredicate<String, String> required,
    Duration ttl,
    Duration lockTimeout,
    boolean saveServerErrors,
    long maxBodyBytes,
    long maxResponseBytes,
    List<String> saveHeaders,
    Consumer<IdempotencyEvent> onEvent) {

  /** Checks the fields. */
  public EngineOptions {
    Objects.requireNonNull(store, "store");
    methods = methods.stream().map(m -> m.toUpperCase(Locale.ROOT)).distinct().toList();
    Objects.requireNonNull(required, "required");
    Objects.requireNonNull(ttl, "ttl");
    Objects.requireNonNull(lockTimeout, "lockTimeout");
    saveHeaders = List.copyOf(saveHeaders);
    Objects.requireNonNull(onEvent, "onEvent");
  }

  /**
   * A builder with the defaults of the protocol.
   *
   * @param store the place that keeps the records
   * @return the builder
   */
  public static Builder builder(IdempotencyStore store) {
    return new Builder(store);
  }

  /** Builds {@link EngineOptions}. */
  public static final class Builder {

    private final IdempotencyStore store;
    private List<String> methods = Defaults.METHODS;
    private BiPredicate<String, String> required = (path, method) -> false;
    private Duration ttl = Defaults.TTL;
    private Duration lockTimeout = Defaults.LOCK_TIMEOUT;
    private boolean saveServerErrors;
    private long maxBodyBytes = Defaults.MAX_BODY_BYTES;
    private long maxResponseBytes = Defaults.MAX_RESPONSE_BYTES;
    private List<String> saveHeaders = List.of();
    private Consumer<IdempotencyEvent> onEvent = IdempotencyEngine.defaultOnEvent();

    private Builder(IdempotencyStore store) {
      this.store = Objects.requireNonNull(store, "store");
    }

    /**
     * The methods to protect, in any case.
     *
     * @param value the methods
     * @return this builder
     */
    public Builder methods(Collection<String> value) {
      this.methods = List.copyOf(value);
      return this;
    }

    /**
     * Refuses a request with no key on each route, or on no route.
     *
     * @param value {@code true} for each route
     * @return this builder
     */
    public Builder required(boolean value) {
      this.required = (path, method) -> value;
      return this;
    }

    /**
     * Refuses a request with no key on these paths.
     *
     * @param paths the paths, as the engine gets them
     * @return this builder
     */
    public Builder requiredPaths(Collection<String> paths) {
      Set<String> set = Set.copyOf(paths);
      this.required = (path, method) -> set.contains(path);
      return this;
    }

    /**
     * Refuses a request with no key when the rule gives {@code true}.
     *
     * @param rule gets the path and the method in upper case
     * @return this builder
     */
    public Builder required(BiPredicate<String, String> rule) {
      this.required = Objects.requireNonNull(rule, "rule");
      return this;
    }

    /**
     * How long a completed record stays.
     *
     * @param value the time
     * @return this builder
     */
    public Builder ttl(Duration value) {
      this.ttl = value;
      return this;
    }

    /**
     * How long an in-flight record stays.
     *
     * @param value the time
     * @return this builder
     */
    public Builder lockTimeout(Duration value) {
      this.lockTimeout = value;
      return this;
    }

    /**
     * Saves a 5xx response too, as Stripe does.
     *
     * @param value {@code true} to save it
     * @return this builder
     */
    public Builder saveServerErrors(boolean value) {
      this.saveServerErrors = value;
      return this;
    }

    /**
     * A bigger request body passes with no protection.
     *
     * @param value the limit in bytes
     * @return this builder
     */
    public Builder maxBodyBytes(long value) {
      this.maxBodyBytes = value;
      return this;
    }

    /**
     * A bigger response is replayed with an empty body.
     *
     * @param value the limit in bytes
     * @return this builder
     */
    public Builder maxResponseBytes(long value) {
      this.maxResponseBytes = value;
      return this;
    }

    /**
     * More response headers to keep, in any case.
     *
     * @param value the header names
     * @return this builder
     */
    public Builder saveHeaders(Collection<String> value) {
      this.saveHeaders = List.copyOf(value);
      return this;
    }

    /**
     * Gets each event, in place of the default.
     *
     * @param value the listener
     * @return this builder
     */
    public Builder onEvent(Consumer<IdempotencyEvent> value) {
      this.onEvent = value;
      return this;
    }

    /**
     * The options.
     *
     * @return the options
     */
    public EngineOptions build() {
      return new EngineOptions(store, methods, required, ttl, lockTimeout, saveServerErrors, maxBodyBytes,
          maxResponseBytes, saveHeaders, onEvent);
    }
  }
}
