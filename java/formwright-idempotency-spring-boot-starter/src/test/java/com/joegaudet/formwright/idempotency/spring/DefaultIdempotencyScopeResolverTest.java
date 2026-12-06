package com.joegaudet.formwright.idempotency.spring;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;

class DefaultIdempotencyScopeResolverTest {

  private final DefaultIdempotencyScopeResolver resolver =
      new DefaultIdempotencyScopeResolver(getClass().getClassLoader());
  private final MockHttpServletRequest request = new MockHttpServletRequest();

  @AfterEach
  void clear() {
    SecurityContextHolder.clearContext();
  }

  @Test
  void theUserIsTheNameOfTheSpringSecurityPrincipal() {
    SecurityContextHolder.getContext().setAuthentication(
        UsernamePasswordAuthenticationToken.authenticated("alice", null, List.of()));
    request.setUserPrincipal(() -> "carol");
    assertThat(resolver.user(request)).isEqualTo("alice");
  }

  @Test
  void anAnonymousAuthenticationIsNoUser() {
    SecurityContextHolder.getContext().setAuthentication(new AnonymousAuthenticationToken("key", "anonymousUser",
        AuthorityUtils.createAuthorityList("ROLE_ANONYMOUS")));
    assertThat(resolver.user(request)).isNull();
  }

  @Test
  void withNoAuthenticationTheUserIsThePrincipalOfTheRequest() {
    request.setUserPrincipal(() -> "carol");
    assertThat(resolver.user(request)).isEqualTo("carol");
  }

  @Test
  void withNothingThereIsNoUser() {
    assertThat(resolver.user(request)).isNull();
  }
}
