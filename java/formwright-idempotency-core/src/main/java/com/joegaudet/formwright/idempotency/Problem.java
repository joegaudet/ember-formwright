package com.joegaudet.formwright.idempotency;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The four problems of the protocol (FR-7), as RFC 9457 problem bodies. The title and the detail of
 * {@code missing-key}, {@code in-progress} and {@code key-reused} are the text of
 * draft-ietf-httpapi-idempotency-key-header-09, section 2.7.
 */
public enum Problem {
  /** A required route got no key. */
  MISSING_KEY("missing-key", 400, "Idempotency-Key is missing",
      "This operation is idempotent and it requires correct usage of Idempotency Key."),
  /** The key is out of the format. */
  INVALID_KEY("invalid-key", 400, "Idempotency-Key is not valid",
      "An Idempotency-Key is a string of 16 to 255 characters from A-Z, a-z, 0-9, \".\", \"_\", \":\" and \"-\"."),
  /** The first request with the key runs now. */
  IN_PROGRESS("in-progress", 409, "A request is outstanding for this Idempotency-Key",
      "A request with the same Idempotency-Key for the same operation is being processed or is outstanding."),
  /** The key came with another request. */
  KEY_REUSED("key-reused", 422, "Idempotency-Key is already used",
      "This operation is idempotent and it requires correct usage of Idempotency Key. Idempotency Key must not be reused across different payloads of this operation.");

  /** The base of each problem type: the guide page. */
  public static final String TYPE_BASE = "https://ember-workbench.dev/formwright/guide/going-further/idempotency.md";

  private final String id;
  private final int status;
  private final String title;
  private final String detail;

  Problem(String id, int status, String title, String detail) {
    this.id = id;
    this.status = status;
    this.title = title;
    this.detail = detail;
  }

  /**
   * The problem with a name of the protocol.
   *
   * @param id for example {@code key-reused}
   * @return the problem
   */
  public static Problem fromId(String id) {
    for (Problem problem : values()) {
      if (problem.id.equals(id)) {
        return problem;
      }
    }
    throw new IllegalArgumentException("No problem " + id);
  }

  /**
   * The name of the problem in the protocol.
   *
   * @return for example {@code key-reused}
   */
  public String id() {
    return id;
  }

  /**
   * The HTTP status.
   *
   * @return 400, 409 or 422
   */
  public int status() {
    return status;
  }

  /**
   * A link to the guide section of the problem.
   *
   * @return the type
   */
  public String type() {
    return TYPE_BASE + "#" + id;
  }

  /**
   * The title of the draft example.
   *
   * @return the title
   */
  public String title() {
    return title;
  }

  /**
   * The detail of the draft example.
   *
   * @return the detail
   */
  public String detail() {
    return detail;
  }

  /**
   * The response of the problem: its status, {@code application/problem+json}, {@code
   * Content-Language: en}, {@code Retry-After: 1} for {@code in-progress}, and the JSON body.
   *
   * @return the response for the adapter to write
   */
  public SavedResponse response() {
    Map<String, Object> body = new LinkedHashMap<>();
    body.put("type", type());
    body.put("title", title);
    body.put("status", status);
    body.put("detail", detail);
    List<Header> headers = new ArrayList<>(List.of(
        new Header("content-type", "application/problem+json"),
        new Header("content-language", "en")));
    if (this == IN_PROGRESS) {
      headers.add(new Header("retry-after", "1"));
    }
    return new SavedResponse(status, headers, Json.write(body).getBytes(StandardCharsets.UTF_8));
  }
}
