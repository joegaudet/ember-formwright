package com.joegaudet.formwright.idempotency;

import java.util.Objects;

/** The result of {@link IdempotencyStore#claim}. */
public sealed interface Claim {

  /**
   * The caller owns the record and runs the handler.
   *
   * @param token the token for {@link IdempotencyStore#complete} and {@link IdempotencyStore#release}
   */
  record Claimed(String token) implements Claim {

    /** Checks the token. */
    public Claimed {
      Objects.requireNonNull(token, "token");
    }
  }

  /**
   * Another request runs the handler now.
   *
   * @param fingerprint the fingerprint of the request that owns the record
   */
  record InFlight(String fingerprint) implements Claim {

    /** Checks the fingerprint. */
    public InFlight {
      Objects.requireNonNull(fingerprint, "fingerprint");
    }
  }

  /**
   * A request finished, and the store has its response.
   *
   * @param fingerprint the fingerprint of the request that made the record
   * @param response the saved response
   */
  record Completed(String fingerprint, SavedResponse response) implements Claim {

    /** Checks the fields. */
    public Completed {
      Objects.requireNonNull(fingerprint, "fingerprint");
      Objects.requireNonNull(response, "response");
    }
  }
}
