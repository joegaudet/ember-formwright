package com.joegaudet.formwright.idempotency;

import java.time.Duration;
import java.util.List;

/** The defaults of the options (protocol/vectors/response.json). */
public final class Defaults {

  /** The methods that the middleware protects. */
  public static final List<String> METHODS = List.of("POST", "PATCH");

  /** How long a completed record stays: 24 hours. */
  public static final Duration TTL = Duration.ofHours(24);

  /** How long an in-flight record stays: 60 seconds. */
  public static final Duration LOCK_TIMEOUT = Duration.ofSeconds(60);

  /** A bigger request body passes with no protection: 10 MiB. */
  public static final long MAX_BODY_BYTES = 10L * 1024 * 1024;

  /** A bigger response is replayed with an empty body: 1 MiB. */
  public static final long MAX_RESPONSE_BYTES = 1024L * 1024;

  private Defaults() {}
}
