package com.joegaudet.formwright.idempotency;

import java.util.Locale;

/** The scope of a request and the store key (FR-2 of the protocol). */
public final class Scopes {

  /** The scope of a request with no principal and no {@code Authorization} header. */
  public static final String ANONYMOUS = "anonymous";

  private Scopes() {}

  /**
   * The default scope of a request: {@code user:<id>} for a signed-in user, else {@code
   * authorization:<SHA-256 of the Authorization header>}, else {@code anonymous}. An empty value
   * counts as no value.
   *
   * @param user the id of the user that the framework knows, or {@code null}
   * @param authorization the value of the {@code Authorization} header, or {@code null}
   * @return the scope that {@link #storeKey} joins with the key
   */
  public static String defaultScope(String user, String authorization) {
    if (user != null && !user.isEmpty()) {
      return "user:" + user;
    }
    if (authorization != null && !authorization.isEmpty()) {
      return "authorization:" + Hashing.sha256Hex(authorization);
    }
    return ANONYMOUS;
  }

  /**
   * The key of a record in the store: the hex SHA-256 of the scope, the method, the path and the
   * key, with a line feed between each part. A store dump shows no client key.
   *
   * @param scope the scope of the request ({@link #defaultScope})
   * @param method the request method. It is put in upper case.
   * @param path the request path as received, with no query string
   * @param key the parsed idempotency key
   * @return 64 lower-case hex characters
   */
  public static String storeKey(String scope, String method, String path, String key) {
    return Hashing.sha256Hex(scope + "\n" + method.toUpperCase(Locale.ROOT) + "\n" + path + "\n" + key);
  }
}
