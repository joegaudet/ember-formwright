package com.joegaudet.formwright.idempotency.redis;

import com.joegaudet.formwright.idempotency.Claim;
import com.joegaudet.formwright.idempotency.Header;
import com.joegaudet.formwright.idempotency.IdempotencyStore;
import com.joegaudet.formwright.idempotency.Json;
import com.joegaudet.formwright.idempotency.SavedResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.data.redis.core.script.RedisScript;

/**
 * A store on Redis, through a Spring Data Redis {@link StringRedisTemplate}. Each record is one key,
 * {@code <prefix><storeKey>}, with a JSON value of a fixed shape:
 *
 * <pre>{@code
 * {"v":1,"state":"in-flight"|"completed","fingerprint":"<hex>","token":"<random>",
 *  "response":{"status":201,"headers":[["location","/orders/41"]],"body":"<base64>"}}
 * }</pre>
 *
 * <p>The stores of the other languages use the same shape, so services in two languages can share
 * one Redis. A claim is {@code SET key json NX PX lockTimeout}. A Lua script checks the state and
 * the token before it completes or releases a record.
 */
public final class RedisStore implements IdempotencyStore {

  /** The prefix of each key when you give none. */
  public static final String DEFAULT_PREFIX = "idempotency:";

  private static final int CLAIM_ATTEMPTS = 5;

  private static final RedisScript<Long> COMPLETE = new DefaultRedisScript<>("""
      local raw = redis.call('GET', KEYS[1])
      if not raw then return 0 end
      local ok, record = pcall(cjson.decode, raw)
      if not ok or record.state ~= 'in-flight' or record.token ~= ARGV[1] then return 0 end
      redis.call('SET', KEYS[1], '{"v":1,"state":"completed","fingerprint":' .. cjson.encode(record.fingerprint)
        .. ',"token":' .. cjson.encode(record.token) .. ',"response":' .. ARGV[2] .. '}', 'PX', ARGV[3])
      return 1
      """, Long.class);

  private static final RedisScript<Long> RELEASE = new DefaultRedisScript<>("""
      local raw = redis.call('GET', KEYS[1])
      if not raw then return 0 end
      local ok, record = pcall(cjson.decode, raw)
      if not ok or record.state ~= 'in-flight' or record.token ~= ARGV[1] then return 0 end
      redis.call('DEL', KEYS[1])
      return 1
      """, Long.class);

  private final StringRedisTemplate redis;
  private final String prefix;

  /**
   * A store with the prefix {@value #DEFAULT_PREFIX}.
   *
   * @param redis the template
   */
  public RedisStore(StringRedisTemplate redis) {
    this(redis, DEFAULT_PREFIX);
  }

  /**
   * A store with a prefix of your choice.
   *
   * @param redis the template
   * @param prefix the text before each store key
   */
  public RedisStore(StringRedisTemplate redis, String prefix) {
    this.redis = redis;
    this.prefix = prefix;
  }

  /**
   * The prefix of each key.
   *
   * @return the prefix
   */
  public String prefix() {
    return prefix;
  }

  @Override
  public Claim claim(String storeKey, String fingerprint, Duration lockTimeout) {
    String key = prefix + storeKey;
    for (int attempt = 0; attempt < CLAIM_ATTEMPTS; attempt++) {
      String token = UUID.randomUUID().toString();
      Map<String, Object> record = new LinkedHashMap<>();
      record.put("v", 1);
      record.put("state", "in-flight");
      record.put("fingerprint", fingerprint);
      record.put("token", token);
      if (Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(key, Json.write(record), lockTimeout))) {
        return new Claim.Claimed(token);
      }
      String raw = redis.opsForValue().get(key);
      if (raw != null) {
        return read(raw);
      }
    }
    throw new IllegalStateException("The record " + key + " changed " + CLAIM_ATTEMPTS + " times during a claim");
  }

  @Override
  public void complete(String storeKey, String token, SavedResponse response, Duration ttl) {
    List<List<String>> headers = new ArrayList<>();
    for (Header header : response.headers()) {
      headers.add(List.of(header.name(), header.value()));
    }
    Map<String, Object> saved = new LinkedHashMap<>();
    saved.put("status", response.status());
    saved.put("headers", headers);
    saved.put("body", Base64.getEncoder().encodeToString(response.body()));
    redis.execute(COMPLETE, List.of(prefix + storeKey), token, Json.write(saved), Long.toString(ttl.toMillis()));
  }

  @Override
  public void release(String storeKey, String token) {
    redis.execute(RELEASE, List.of(prefix + storeKey), token);
  }

  private static Claim read(String raw) {
    if (!(Json.parse(raw) instanceof Map<?, ?> record) || !(record.get("fingerprint") instanceof String fingerprint)) {
      throw new IllegalStateException("A Redis record of the store is not valid: " + raw);
    }
    if (!"completed".equals(record.get("state"))) {
      return new Claim.InFlight(fingerprint);
    }
    if (!(record.get("response") instanceof Map<?, ?> response)
        || !(response.get("status") instanceof Number status)
        || !(response.get("headers") instanceof List<?> pairs)
        || !(response.get("body") instanceof String body)) {
      throw new IllegalStateException("A completed Redis record of the store has no valid response: " + raw);
    }
    List<Header> headers = new ArrayList<>();
    for (Object pair : pairs) {
      if (!(pair instanceof List<?> list) || list.size() != 2
          || !(list.get(0) instanceof String name) || !(list.get(1) instanceof String value)) {
        throw new IllegalStateException("A Redis record of the store has a header that is not valid: " + raw);
      }
      headers.add(new Header(name, value));
    }
    return new Claim.Completed(fingerprint,
        new SavedResponse(status.intValue(), headers, Base64.getDecoder().decode(body)));
  }
}
