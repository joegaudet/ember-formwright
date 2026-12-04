package com.joegaudet.formwright.idempotency;

import java.util.Arrays;
import java.util.List;
import java.util.Objects;

/**
 * A response as the store keeps it and as the middleware replays it. The body is a copy, so a
 * saved response does not change.
 *
 * @param status the HTTP status
 * @param headers the kept headers: lower-case names, in the order of the response
 * @param body the body. It is empty when the response was over {@code maxResponseBytes}.
 */
public record SavedResponse(int status, List<Header> headers, byte[] body) {

  /** Copies the headers and the body. */
  public SavedResponse {
    headers = List.copyOf(Objects.requireNonNull(headers, "headers"));
    body = Objects.requireNonNull(body, "body").clone();
  }

  /**
   * The body.
   *
   * @return a copy of the body
   */
  @Override
  public byte[] body() {
    return body.clone();
  }

  /**
   * The size of the body, with no copy.
   *
   * @return the number of bytes
   */
  public int bodyLength() {
    return body.length;
  }

  @Override
  public boolean equals(Object other) {
    return other instanceof SavedResponse that
        && status == that.status
        && headers.equals(that.headers)
        && Arrays.equals(body, that.body);
  }

  @Override
  public int hashCode() {
    return Objects.hash(status, headers, Arrays.hashCode(body));
  }

  @Override
  public String toString() {
    return "SavedResponse[status=" + status + ", headers=" + headers + ", body=" + body.length + " bytes]";
  }
}
