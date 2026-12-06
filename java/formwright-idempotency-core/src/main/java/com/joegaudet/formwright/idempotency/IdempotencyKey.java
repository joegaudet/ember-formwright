package com.joegaudet.formwright.idempotency;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The parse of the {@code Idempotency-Key} header (FR-1 of the protocol). */
public final class IdempotencyKey {

  /** The name of the request header. */
  public static final String HEADER = "Idempotency-Key";

  /**
   * The published format of a key: 16 to 255 characters from {@code A-Z}, {@code a-z}, {@code
   * 0-9}, {@code .}, {@code _}, {@code :} and {@code -}. A UUID matches it.
   */
  public static final Pattern KEY_PATTERN = Pattern.compile("^[A-Za-z0-9._:-]{16,255}$");

  private static final Pattern QUOTED = Pattern.compile("^\"([^\"\\\\]*)\"$");

  private IdempotencyKey() {}

  /**
   * Reads the value of the {@code Idempotency-Key} header. The value is a Structured Field string
   * ({@code "8e03978e-…"}) or, as Stripe clients send it, a bare token. The vectors in
   * protocol/vectors/keys.json define each case.
   *
   * @param header the field value after the framework joins repeated lines, or {@code null} when
   *     the request has no such header
   * @return {@code valid} with the key, {@code missing} for no value, or {@code invalid}
   */
  public static KeyResult parse(String header) {
    if (header == null) {
      return KeyResult.MISSING;
    }
    String value = trim(header);
    if (value.isEmpty()) {
      return KeyResult.MISSING;
    }
    Matcher quoted = QUOTED.matcher(value);
    String candidate = quoted.matches() ? quoted.group(1) : value;
    return KEY_PATTERN.matcher(candidate).matches() ? KeyResult.valid(candidate) : KeyResult.INVALID;
  }

  /** Removes spaces and tabs at the two ends, and no other character. */
  private static String trim(String value) {
    int start = 0;
    int end = value.length();
    while (start < end && isBlank(value.charAt(start))) {
      start++;
    }
    while (end > start && isBlank(value.charAt(end - 1))) {
      end--;
    }
    return value.substring(start, end);
  }

  private static boolean isBlank(char c) {
    return c == ' ' || c == '\t';
  }
}
