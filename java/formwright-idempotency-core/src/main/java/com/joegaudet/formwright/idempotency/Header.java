package com.joegaudet.formwright.idempotency;

import java.util.Objects;

/**
 * One HTTP header line.
 *
 * @param name the header name
 * @param value the header value
 */
public record Header(String name, String value) {

  /** Checks the fields. */
  public Header {
    Objects.requireNonNull(name, "name");
    Objects.requireNonNull(value, "value");
  }
}
