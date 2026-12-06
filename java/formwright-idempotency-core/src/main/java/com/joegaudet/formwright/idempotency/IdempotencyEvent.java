package com.joegaudet.formwright.idempotency;

import java.time.Duration;
import java.util.Objects;

/**
 * What the middleware did with one request (FR-9 of the protocol). {@code onEvent} gets it.
 *
 * @param type what happened
 * @param method the request method, in upper case
 * @param path the request path
 * @param storeKey the hashed store key, when the request had a valid key and a body under the
 *     limit, else {@code null}
 * @param duration the time from the start of the request in the middleware
 */
public record IdempotencyEvent(Type type, String method, String path, String storeKey, Duration duration) {

  /** Checks the fields. */
  public IdempotencyEvent {
    Objects.requireNonNull(type, "type");
    Objects.requireNonNull(method, "method");
    Objects.requireNonNull(path, "path");
    Objects.requireNonNull(duration, "duration");
  }

  /** The name of an event. */
  public enum Type {
    /** A request claimed its key, and the handler runs. */
    CLAIMED("claimed"),
    /** The record keeps the response of the handler. */
    SAVED("saved"),
    /** The record is deleted after a status that a retry can fix, or an exception. */
    RELEASED("released"),
    /** A retry got the saved response. */
    REPLAYED("replayed"),
    /** A retry came while the first request runs: 409. */
    IN_PROGRESS("in-progress"),
    /** The key came with another request: 422. */
    KEY_REUSED("key-reused"),
    /** A required route got no key: 400. */
    MISSING_KEY("missing-key"),
    /** The key is out of the format: 400. */
    INVALID_KEY("invalid-key"),
    /** The body is over {@code maxBodyBytes}, so the request has no protection. */
    TOO_LARGE("too-large"),
    /** A required route has the anonymous scope. The engine reports it one time. */
    ANONYMOUS_SCOPE("anonymous-scope");

    private final String id;

    Type(String id) {
      this.id = id;
    }

    /**
     * The name of the event in the protocol.
     *
     * @return for example {@code in-progress}
     */
    public String id() {
      return id;
    }

    @Override
    public String toString() {
      return id;
    }
  }
}
