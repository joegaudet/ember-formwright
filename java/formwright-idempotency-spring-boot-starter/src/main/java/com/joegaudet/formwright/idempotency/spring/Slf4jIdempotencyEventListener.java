package com.joegaudet.formwright.idempotency.spring;

import com.joegaudet.formwright.idempotency.IdempotencyEngine;
import com.joegaudet.formwright.idempotency.IdempotencyEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The default listener: one SLF4J line for each event, at debug, and at warn for {@code too-large}
 * and {@code anonymous-scope}. The logger is {@value #LOGGER_NAME}.
 */
public final class Slf4jIdempotencyEventListener implements IdempotencyEventListener {

  /** The name of the logger. */
  public static final String LOGGER_NAME = "com.joegaudet.formwright.idempotency";

  private static final Logger LOGGER = LoggerFactory.getLogger(LOGGER_NAME);

  @Override
  public void onEvent(IdempotencyEvent event) {
    String warning = IdempotencyEngine.warningOf(event.type());
    if (warning != null) {
      LOGGER.warn("[idempotency] {} {}: {}", event.method(), event.path(), warning);
    } else if (LOGGER.isDebugEnabled()) {
      LOGGER.debug("[idempotency] {} {}: {} ({} ms)", event.method(), event.path(), event.type().id(),
          event.duration().toMillis());
    }
  }
}
