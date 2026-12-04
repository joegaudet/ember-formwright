package com.joegaudet.formwright.idempotency.spring;

import jakarta.servlet.http.HttpServletRequest;
import java.security.Principal;
import org.springframework.util.ClassUtils;

/**
 * The default user of a request: the name of the Spring Security principal when Spring Security is
 * present and the request is not anonymous, else the name of {@link
 * HttpServletRequest#getUserPrincipal()}, else no user.
 */
public final class DefaultIdempotencyScopeResolver implements IdempotencyScopeResolver {

  private static final String SECURITY_CONTEXT_HOLDER =
      "org.springframework.security.core.context.SecurityContextHolder";

  private final boolean springSecurity;

  /**
   * A resolver that looks for Spring Security in a class loader.
   *
   * @param classLoader the class loader of the app
   */
  public DefaultIdempotencyScopeResolver(ClassLoader classLoader) {
    this.springSecurity = ClassUtils.isPresent(SECURITY_CONTEXT_HOLDER, classLoader);
  }

  @Override
  public String user(HttpServletRequest request) {
    if (springSecurity) {
      String name = SpringSecurity.user();
      if (name != null) {
        return name;
      }
    }
    Principal principal = request.getUserPrincipal();
    return principal == null ? null : principal.getName();
  }

  /** The only class that loads Spring Security. */
  private static final class SpringSecurity {

    private static final org.springframework.security.authentication.AuthenticationTrustResolver TRUST =
        new org.springframework.security.authentication.AuthenticationTrustResolverImpl();

    private SpringSecurity() {}

    static String user() {
      org.springframework.security.core.Authentication authentication =
          org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
      if (authentication == null || !authentication.isAuthenticated() || TRUST.isAnonymous(authentication)) {
        return null;
      }
      return authentication.getName();
    }
  }
}
