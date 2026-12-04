package com.joegaudet.formwright.idempotency.spring;

import jakarta.servlet.http.HttpServletRequest;

/**
 * Gives the user of a request, for the scope of its key (FR-2 of the protocol). With a user, the
 * scope is {@code user:<user>}. With no user, the scope is the SHA-256 of the {@code
 * Authorization} header, else {@code anonymous}. Declare a bean of this type to replace {@link
 * DefaultIdempotencyScopeResolver}.
 */
@FunctionalInterface
public interface IdempotencyScopeResolver {

  /**
   * The user of a request.
   *
   * @param request the request
   * @return the id of the user, or {@code null} for no user
   */
  String user(HttpServletRequest request);
}
