package com.joegaudet.formwright.idempotency.spring;

import jakarta.servlet.ServletRequestEvent;
import jakarta.servlet.ServletRequestListener;

/**
 * Finishes a claim at the end of a request when no dispatch finished it, for example after {@code
 * sendError} with no error page. Without it, the record stays in flight until {@code lockTimeout}.
 */
public final class IdempotencyRequestListener implements ServletRequestListener {

  private final IdempotencyFilter filter;

  /**
   * A listener for a filter.
   *
   * @param filter the filter that made the claims
   */
  public IdempotencyRequestListener(IdempotencyFilter filter) {
    this.filter = filter;
  }

  @Override
  public void requestDestroyed(ServletRequestEvent event) {
    filter.finishLeftover(event.getServletRequest());
  }
}
