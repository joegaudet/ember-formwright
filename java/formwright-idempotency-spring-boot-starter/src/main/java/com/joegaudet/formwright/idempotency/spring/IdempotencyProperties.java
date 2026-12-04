package com.joegaudet.formwright.idempotency.spring;

import com.joegaudet.formwright.idempotency.Defaults;
import com.joegaudet.formwright.idempotency.redis.RedisStore;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.unit.DataSize;

/** The {@code formwright.idempotency.*} properties. Each default is the default of the protocol. */
@ConfigurationProperties("formwright.idempotency")
public class IdempotencyProperties {

  /** The kinds of store. */
  public enum StoreType {
    /** A store in the memory of the process. */
    MEMORY,
    /** A store on the {@code StringRedisTemplate} of the app. */
    REDIS,
    /** A store in a SQL table, on the {@code JdbcTemplate} of the app. */
    JDBC
  }

  /** Turns the middleware on or off. */
  private boolean enabled = true;

  /** The store of the records. A store bean of the app wins over this property. */
  private StoreType store = StoreType.MEMORY;

  /** The methods to protect. */
  private List<String> methods = new ArrayList<>(Defaults.METHODS);

  /**
   * Refuse a request with no key: "true" for each route, "false" for no route, or a list of paths.
   * The {@link Idempotent} annotation also marks a handler as required.
   */
  private List<String> required = new ArrayList<>(List.of("false"));

  /** How long a completed record stays. */
  private Duration ttl = Defaults.TTL;

  /** How long an in-flight record stays when its request does not finish. */
  private Duration lockTimeout = Defaults.LOCK_TIMEOUT;

  /** Save a 5xx response too. A 408, 425 and 429 still release the key. */
  private boolean saveServerErrors;

  /** A bigger request body passes with no protection. */
  private DataSize maxBodyBytes = DataSize.ofBytes(Defaults.MAX_BODY_BYTES);

  /** A bigger response is replayed with its status and headers and an empty body. */
  private DataSize maxResponseBytes = DataSize.ofBytes(Defaults.MAX_RESPONSE_BYTES);

  /** More response headers to keep in a record. Set-Cookie is never kept. */
  private List<String> saveHeaders = new ArrayList<>();

  /** The options of the Redis store. */
  private final Redis redis = new Redis();

  /** The options of the JDBC store. */
  private final Jdbc jdbc = new Jdbc();

  /** The options of the Redis store. */
  public static class Redis {

    /** The text before each store key. */
    private String prefix = RedisStore.DEFAULT_PREFIX;

    /**
     * The text before each store key.
     *
     * @return the prefix
     */
    public String getPrefix() {
      return prefix;
    }

    /**
     * Sets the text before each store key.
     *
     * @param prefix the prefix
     */
    public void setPrefix(String prefix) {
      this.prefix = prefix;
    }
  }

  /** The options of the JDBC store. */
  public static class Jdbc {

    /** The table of the records. */
    private String table = "idempotency_records";

    /**
     * The table of the records.
     *
     * @return the table name
     */
    public String getTable() {
      return table;
    }

    /**
     * Sets the table of the records.
     *
     * @param table the table name
     */
    public void setTable(String table) {
      this.table = table;
    }
  }

  /**
   * Whether the middleware is on.
   *
   * @return {@code true} when on
   */
  public boolean isEnabled() {
    return enabled;
  }

  /**
   * Turns the middleware on or off.
   *
   * @param enabled {@code true} for on
   */
  public void setEnabled(boolean enabled) {
    this.enabled = enabled;
  }

  /**
   * The store of the records.
   *
   * @return the store type
   */
  public StoreType getStore() {
    return store;
  }

  /**
   * Sets the store of the records.
   *
   * @param store the store type
   */
  public void setStore(StoreType store) {
    this.store = store;
  }

  /**
   * The methods to protect.
   *
   * @return the methods
   */
  public List<String> getMethods() {
    return methods;
  }

  /**
   * Sets the methods to protect.
   *
   * @param methods the methods
   */
  public void setMethods(List<String> methods) {
    this.methods = methods;
  }

  /**
   * The required routes: "true", "false", or paths.
   *
   * @return the values
   */
  public List<String> getRequired() {
    return required;
  }

  /**
   * Sets the required routes: "true", "false", or paths.
   *
   * @param required the values
   */
  public void setRequired(List<String> required) {
    this.required = required;
  }

  /**
   * How long a completed record stays.
   *
   * @return the time
   */
  public Duration getTtl() {
    return ttl;
  }

  /**
   * Sets how long a completed record stays.
   *
   * @param ttl the time
   */
  public void setTtl(Duration ttl) {
    this.ttl = ttl;
  }

  /**
   * How long an in-flight record stays.
   *
   * @return the time
   */
  public Duration getLockTimeout() {
    return lockTimeout;
  }

  /**
   * Sets how long an in-flight record stays.
   *
   * @param lockTimeout the time
   */
  public void setLockTimeout(Duration lockTimeout) {
    this.lockTimeout = lockTimeout;
  }

  /**
   * Whether a 5xx response is saved.
   *
   * @return {@code true} to save it
   */
  public boolean isSaveServerErrors() {
    return saveServerErrors;
  }

  /**
   * Sets whether a 5xx response is saved.
   *
   * @param saveServerErrors {@code true} to save it
   */
  public void setSaveServerErrors(boolean saveServerErrors) {
    this.saveServerErrors = saveServerErrors;
  }

  /**
   * The largest request body with protection.
   *
   * @return the size
   */
  public DataSize getMaxBodyBytes() {
    return maxBodyBytes;
  }

  /**
   * Sets the largest request body with protection.
   *
   * @param maxBodyBytes the size
   */
  public void setMaxBodyBytes(DataSize maxBodyBytes) {
    this.maxBodyBytes = maxBodyBytes;
  }

  /**
   * The largest response body that a record keeps.
   *
   * @return the size
   */
  public DataSize getMaxResponseBytes() {
    return maxResponseBytes;
  }

  /**
   * Sets the largest response body that a record keeps.
   *
   * @param maxResponseBytes the size
   */
  public void setMaxResponseBytes(DataSize maxResponseBytes) {
    this.maxResponseBytes = maxResponseBytes;
  }

  /**
   * More response headers to keep.
   *
   * @return the header names
   */
  public List<String> getSaveHeaders() {
    return saveHeaders;
  }

  /**
   * Sets more response headers to keep.
   *
   * @param saveHeaders the header names
   */
  public void setSaveHeaders(List<String> saveHeaders) {
    this.saveHeaders = saveHeaders;
  }

  /**
   * The options of the Redis store.
   *
   * @return the options
   */
  public Redis getRedis() {
    return redis;
  }

  /**
   * The options of the JDBC store.
   *
   * @return the options
   */
  public Jdbc getJdbc() {
    return jdbc;
  }
}
