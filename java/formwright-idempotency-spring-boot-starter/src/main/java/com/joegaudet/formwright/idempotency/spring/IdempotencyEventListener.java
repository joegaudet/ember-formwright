package com.joegaudet.formwright.idempotency.spring;

import com.joegaudet.formwright.idempotency.IdempotencyEvent;

/**
 * Gets each event of the middleware (FR-9 of the protocol). Each bean of this type gets each event.
 * When the app declares no bean of this type, {@link Slf4jIdempotencyEventListener} writes the
 * events to the log. The listener runs on the request thread, so keep it fast.
 */
@FunctionalInterface
public interface IdempotencyEventListener {

  /**
   * Gets an event.
   *
   * @param event the event
   */
  void onEvent(IdempotencyEvent event);
}
