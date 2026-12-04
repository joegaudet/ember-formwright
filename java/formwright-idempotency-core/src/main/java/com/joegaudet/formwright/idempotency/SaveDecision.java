package com.joegaudet.formwright.idempotency;

/** What the middleware does with a record after the handler (FR-5 of the protocol). */
public enum SaveDecision {
  /** Complete the record with the response. */
  SAVE("save"),
  /** Delete the record, so that a retry runs the handler again. */
  RELEASE("release");

  private final String id;

  SaveDecision(String id) {
    this.id = id;
  }

  /**
   * The name in the vectors.
   *
   * @return {@code save} or {@code release}
   */
  public String id() {
    return id;
  }
}
