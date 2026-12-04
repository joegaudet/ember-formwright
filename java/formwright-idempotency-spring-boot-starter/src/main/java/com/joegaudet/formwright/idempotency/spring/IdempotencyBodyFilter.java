package com.joegaudet.formwright.idempotency.spring;

import com.joegaudet.formwright.idempotency.IdempotencyEngine;
import com.joegaudet.formwright.idempotency.IdempotencyKey;
import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.core.Ordered;

/**
 * The first filter: it wraps a request that the engine will hash in a {@link CachedBodyRequest},
 * before any other filter reads the body. Spring Security, for example, reads the form parameters
 * of a POST for its CSRF token, and a servlet container gives the body one time.
 *
 * <p>It wraps only a request with a protected method, a valid {@code Idempotency-Key} and no
 * {@code Content-Length} over {@code maxBodyBytes}. The engine runs later, in {@link
 * IdempotencyFilter}, after Spring Security sets the user.
 */
public final class IdempotencyBodyFilter implements Filter {

  /** The order of the filter: before each filter of Spring Boot and Spring Security. */
  public static final int DEFAULT_ORDER = Ordered.HIGHEST_PRECEDENCE + 10;

  private final IdempotencyEngine engine;
  private final MultipartConfigElement multipart;

  /**
   * A filter for an engine.
   *
   * @param engine the engine, for its methods and {@code maxBodyBytes}
   * @param multipart the multipart limits of the app, or {@code null}
   */
  public IdempotencyBodyFilter(IdempotencyEngine engine, MultipartConfigElement multipart) {
    this.engine = engine;
    this.multipart = multipart;
  }

  @Override
  public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)
      throws IOException, ServletException {
    if (request instanceof HttpServletRequest http && shouldWrap(http)) {
      CachedBodyRequest cached = new CachedBodyRequest(http, engine.options().maxBodyBytes(), multipart);
      http.setAttribute(CachedBodyRequest.ATTRIBUTE, cached);
      chain.doFilter(cached, response);
      return;
    }
    chain.doFilter(request, response);
  }

  private boolean shouldWrap(HttpServletRequest request) {
    return engine.protects(request.getMethod())
        && request.getAttribute(CachedBodyRequest.ATTRIBUTE) == null
        && request.getContentLengthLong() <= engine.options().maxBodyBytes()
        && IdempotencyKey.parse(request.getHeader(IdempotencyKey.HEADER)).isValid();
  }
}
