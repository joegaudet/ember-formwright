package com.joegaudet.formwright.idempotency;

import java.util.Objects;

/** The result of {@link IdempotencyEngine#begin}. */
public sealed interface Begin {

  /** Run the handler with no protection. */
  record Pass() implements Begin {}

  /**
   * Write this response, and do not run the handler: a replay or a problem.
   *
   * @param response the response to write
   */
  record Respond(SavedResponse response) implements Begin {

    /** Checks the response. */
    public Respond {
      Objects.requireNonNull(response, "response");
    }
  }

  /**
   * Run the handler, then call {@link IdempotencyEngine#finish} with its response, or {@link
   * IdempotencyEngine#abort} on an exception.
   *
   * @param ticket the claim of the request
   */
  record Proceed(Ticket ticket) implements Begin {

    /** Checks the ticket. */
    public Proceed {
      Objects.requireNonNull(ticket, "ticket");
    }
  }
}
