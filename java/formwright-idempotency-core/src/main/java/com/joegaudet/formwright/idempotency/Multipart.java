package com.joegaudet.formwright.idempotency;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

/** The split of a {@code multipart/form-data} body (FR-3a of the protocol). */
public final class Multipart {

  private static final byte[] CRLF = {'\r', '\n'};
  private static final byte DASH = '-';

  /**
   * The bytes of one part in the body: its headers and its content, with no boundary line.
   *
   * @param start the index of the first byte
   * @param end the index after the last byte
   */
  public record Range(int start, int end) {

    /**
     * The number of bytes.
     *
     * @return {@code end - start}
     */
    public int length() {
      return end - start;
    }
  }

  private Multipart() {}

  /**
   * The boundary of a {@code multipart/form-data} content type. The media type compare and the
   * parameter name compare ignore case. A boundary in quotes loses its quotes.
   *
   * @param contentType the value of the {@code Content-Type} header, or {@code null}
   * @return the boundary, or empty for another media type or no boundary parameter
   */
  public static Optional<String> boundaryOf(String contentType) {
    if (contentType == null || contentType.isEmpty()) {
      return Optional.empty();
    }
    String[] pieces = contentType.split(";", -1);
    if (!pieces[0].trim().toLowerCase(Locale.ROOT).equals("multipart/form-data")) {
      return Optional.empty();
    }
    for (int i = 1; i < pieces.length; i++) {
      String parameter = pieces[i];
      int equals = parameter.indexOf('=');
      if (equals < 0 || !parameter.substring(0, equals).trim().toLowerCase(Locale.ROOT).equals("boundary")) {
        continue;
      }
      String value = parameter.substring(equals + 1).trim();
      if (value.length() >= 2 && value.startsWith("\"") && value.endsWith("\"")) {
        value = value.substring(1, value.length() - 1);
      }
      return value.isEmpty() ? Optional.empty() : Optional.of(value);
    }
    return Optional.empty();
  }

  /**
   * Splits a {@code multipart/form-data} body into its parts. A browser makes a new boundary for
   * each send, so the fingerprint uses the parts only.
   *
   * @param body the raw body
   * @param boundary the boundary from {@link #boundaryOf}
   * @return the range of each part (headers and content), or empty when the body has no delimiter
   *     or no closing delimiter
   */
  public static Optional<List<Range>> split(byte[] body, String boundary) {
    byte[] delimiter = ("--" + boundary).getBytes(StandardCharsets.UTF_8);
    byte[] next = new byte[delimiter.length + 2];
    System.arraycopy(CRLF, 0, next, 0, 2);
    System.arraycopy(delimiter, 0, next, 2, delimiter.length);
    int position;
    if (startsWith(body, delimiter, 0)) {
      position = 0;
    } else {
      int found = indexOf(body, next, 0);
      if (found < 0) {
        return Optional.empty();
      }
      position = found + 2;
    }
    List<Range> parts = new ArrayList<>();
    while (true) {
      position += delimiter.length;
      if (position + 1 < body.length && body[position] == DASH && body[position + 1] == DASH) {
        return Optional.of(parts);
      }
      int lineEnd = indexOf(body, CRLF, position);
      if (lineEnd < 0) {
        return Optional.empty();
      }
      int start = lineEnd + 2;
      int end = indexOf(body, next, start);
      if (end < 0) {
        return Optional.empty();
      }
      parts.add(new Range(start, end));
      position = end + 2;
    }
  }

  private static boolean startsWith(byte[] haystack, byte[] needle, int from) {
    if (from + needle.length > haystack.length) {
      return false;
    }
    for (int i = 0; i < needle.length; i++) {
      if (haystack[from + i] != needle[i]) {
        return false;
      }
    }
    return true;
  }

  /**
   * The first index of a byte sequence.
   *
   * @param haystack the bytes to search
   * @param needle the bytes to find
   * @param from the first index to try
   * @return the index, or -1
   */
  public static int indexOf(byte[] haystack, byte[] needle, int from) {
    byte first = needle[0];
    int last = haystack.length - needle.length;
    for (int i = Math.max(from, 0); i <= last; i++) {
      if (haystack[i] == first && startsWith(haystack, needle, i)) {
        return i;
      }
    }
    return -1;
  }
}
