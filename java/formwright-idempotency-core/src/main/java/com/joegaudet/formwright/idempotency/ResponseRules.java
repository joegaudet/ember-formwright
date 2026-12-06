package com.joegaudet.formwright.idempotency;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** What a record keeps of a response, and when the middleware saves it (FR-5 and FR-6). */
public final class ResponseRules {

  /** The response headers that a record keeps. {@code saveHeaders} adds more. */
  public static final List<String> SAVED_HEADERS = List.of(
      "content-type", "content-language", "location", "etag", "last-modified", "cache-control", "link");

  /** The response headers that a record never keeps, also when {@code saveHeaders} names them. */
  public static final List<String> NEVER_SAVED_HEADERS = List.of("set-cookie", "content-length", "transfer-encoding");

  /** The header that marks a replay. */
  public static final Header REPLAYED_HEADER = new Header("Idempotent-Replayed", "true");

  private ResponseRules() {}

  /**
   * What the middleware does with a record after the handler. A 5xx, a 408, a 425 and a 429
   * release the record, so that a retry runs the handler again. Each other status is saved.
   *
   * @param status the status of the handler response
   * @param saveServerErrors save a 5xx too, as Stripe does
   * @return {@code SAVE} or {@code RELEASE}
   */
  public static SaveDecision saveDecision(int status, boolean saveServerErrors) {
    if (status == 408 || status == 425 || status == 429) {
      return SaveDecision.RELEASE;
    }
    if (status >= 500 && !saveServerErrors) {
      return SaveDecision.RELEASE;
    }
    return SaveDecision.SAVE;
  }

  /**
   * The headers that a record keeps, from the headers of a response.
   *
   * @param headers the name and the value of each response header, in order
   * @param saveHeaders more names to keep, in any case
   * @return the kept headers, with lower-case names, in the order of the response
   */
  public static List<Header> savedHeaders(Iterable<Header> headers, Collection<String> saveHeaders) {
    Set<String> keep = new HashSet<>(SAVED_HEADERS);
    for (String name : saveHeaders) {
      keep.add(name.toLowerCase(Locale.ROOT));
    }
    NEVER_SAVED_HEADERS.forEach(keep::remove);
    List<Header> out = new ArrayList<>();
    for (Header header : headers) {
      String lower = header.name().toLowerCase(Locale.ROOT);
      if (keep.contains(lower)) {
        out.add(new Header(lower, header.value()));
      }
    }
    return out;
  }

  /**
   * Whether a record keeps the body of a response.
   *
   * @param bytes the size of the body
   * @param maxResponseBytes the limit
   * @return {@code true} when the body is at the limit or under it
   */
  public static boolean fitsResponseLimit(long bytes, long maxResponseBytes) {
    return bytes <= maxResponseBytes;
  }
}
