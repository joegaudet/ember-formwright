package com.joegaudet.formwright.idempotency.spring;

import static org.assertj.core.api.Assertions.assertThat;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.joegaudet.formwright.idempotency.IdempotencyEvent;
import java.time.Duration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

class Slf4jIdempotencyEventListenerTest {

  private final Logger logger = (Logger) LoggerFactory.getLogger(Slf4jIdempotencyEventListener.LOGGER_NAME);
  private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
  private Level level;

  @BeforeEach
  void attach() {
    level = logger.getLevel();
    logger.setLevel(Level.DEBUG);
    appender.start();
    logger.addAppender(appender);
  }

  @AfterEach
  void detach() {
    logger.detachAppender(appender);
    logger.setLevel(level);
  }

  private static IdempotencyEvent event(IdempotencyEvent.Type type) {
    return new IdempotencyEvent(type, "POST", "/orders", "a".repeat(64), Duration.ofMillis(3));
  }

  @Test
  void eachEventIsOneDebugLine() {
    new Slf4jIdempotencyEventListener().onEvent(event(IdempotencyEvent.Type.REPLAYED));
    assertThat(appender.list).singleElement().satisfies(line -> {
      assertThat(line.getLevel()).isEqualTo(Level.DEBUG);
      assertThat(line.getFormattedMessage()).isEqualTo("[idempotency] POST /orders: replayed (3 ms)");
    });
  }

  @Test
  void tooLargeAndAnonymousScopeAreWarnings() {
    Slf4jIdempotencyEventListener listener = new Slf4jIdempotencyEventListener();
    listener.onEvent(event(IdempotencyEvent.Type.TOO_LARGE));
    listener.onEvent(event(IdempotencyEvent.Type.ANONYMOUS_SCOPE));
    assertThat(appender.list).extracting(ILoggingEvent::getLevel).containsExactly(Level.WARN, Level.WARN);
    assertThat(appender.list.getFirst().getFormattedMessage())
        .isEqualTo("[idempotency] POST /orders: the body is over maxBodyBytes, so the request has no protection.");
  }
}
