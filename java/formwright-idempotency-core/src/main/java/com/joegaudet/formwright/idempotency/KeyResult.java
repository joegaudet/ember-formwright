package com.joegaudet.formwright.idempotency;

/**
 * The result of {@link IdempotencyKey#parse}.
 *
 * @param result {@code valid}, {@code missing} or {@code invalid}
 * @param key the key when the result is {@code valid}, else {@code null}
 */
public record KeyResult(String result, String key) {

  /** No value, or an empty value. */
  public static final KeyResult MISSING = new KeyResult("missing", null);

  /** A value out of the format. */
  public static final KeyResult INVALID = new KeyResult("invalid", null);

  /**
   * A valid key.
   *
   * @param key the key
   * @return the result
   */
  public static KeyResult valid(String key) {
    return new KeyResult("valid", key);
  }

  /**
   * Whether the key is valid.
   *
   * @return {@code true} for a valid key
   */
  public boolean isValid() {
    return key != null;
  }

  /**
   * Whether the request has no key.
   *
   * @return {@code true} for a missing key
   */
  public boolean isMissing() {
    return "missing".equals(result);
  }
}
