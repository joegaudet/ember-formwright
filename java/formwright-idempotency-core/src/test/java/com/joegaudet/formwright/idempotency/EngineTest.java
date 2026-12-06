package com.joegaudet.formwright.idempotency;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;

/** The engine as an adapter drives it: begin, then the handler, then finish or abort. */
class EngineTest {

  private static final String KEY = "8e03978e-40d5-43e8-bc93-6894a57f9324";
  private static final String ORDER = "{\"sku\":\"TBL-OAK-180\",\"qty\":1}";

  private final FakeClock clock = new FakeClock();
  private final MemoryStore store = new MemoryStore(clock);
  private final List<IdempotencyEvent> events = new ArrayList<>();
  private final AtomicInteger calls = new AtomicInteger();

  /** A request of a test. Each field has a default. */
  private record Send(String method, String path, String query, String key, String user, String authorization,
      String contentType, byte[] body, boolean marked) {

    static Send post(String path) {
      return new Send("POST", path, "", "\"" + KEY + "\"", null, null, "application/json", ORDER.getBytes(UTF_8), false);
    }

    Send method(String value) {
      return new Send(value, path, query, key, user, authorization, contentType, body, marked);
    }

    Send query(String value) {
      return new Send(method, path, value, key, user, authorization, contentType, body, marked);
    }

    Send key(String value) {
      return new Send(method, path, query, value, user, authorization, contentType, body, marked);
    }

    Send user(String value) {
      return new Send(method, path, query, key, value, authorization, contentType, body, marked);
    }

    Send authorization(String value) {
      return new Send(method, path, query, key, user, value, contentType, body, marked);
    }

    Send body(String text) {
      return new Send(method, path, query, key, user, authorization, contentType, text.getBytes(UTF_8), marked);
    }

    Send body(String type, byte[] bytes) {
      return new Send(method, path, query, key, user, authorization, type, bytes, marked);
    }

    Send withMark() {
      return new Send(method, path, query, key, user, authorization, contentType, body, true);
    }
  }

  /** What the handler of a test answers. */
  private record Handler(int status, List<Header> headers, byte[] body, RuntimeException error) {

    static Handler created() {
      return new Handler(201, List.of(
          new Header("Content-Type", "application/json"),
          new Header("Location", "/orders/41"),
          new Header("Set-Cookie", "session=1"),
          new Header("X-Request-Id", "r-1")), "{\"id\":41}".getBytes(UTF_8), null);
    }

    static Handler status(int status) {
      return new Handler(status, List.of(new Header("Content-Type", "text/plain")), ("status " + status).getBytes(UTF_8), null);
    }

    static Handler failing() {
      return new Handler(0, List.of(), new byte[0], new IllegalStateException("the handler failed"));
    }

    Handler body(byte[] value) {
      return new Handler(status, headers, value, error);
    }
  }

  private IdempotencyEngine engine(Consumer<EngineOptions.Builder> options) {
    EngineOptions.Builder builder = EngineOptions.builder(store).onEvent(events::add);
    options.accept(builder);
    return new IdempotencyEngine(builder.build());
  }

  private IdempotencyEngine engine() {
    return engine(options -> { });
  }

  private SavedResponse send(IdempotencyEngine engine, Send send, Handler handler) throws IOException {
    EngineRequest request = EngineRequest.builder()
        .method(send.method())
        .path(send.path())
        .target(send.query().isEmpty() ? send.path() : send.path() + "?" + send.query())
        .key(send.key())
        .contentType(send.contentType())
        .contentLength(send.body().length)
        .scope(() -> Scopes.defaultScope(send.user(), send.authorization()))
        .body(send::body)
        .markedRequired(send::marked)
        .build();
    Begin begin = engine.begin(request);
    return switch (begin) {
      case Begin.Pass pass -> run(handler);
      case Begin.Respond respond -> respond.response();
      case Begin.Proceed proceed -> {
        SavedResponse response;
        try {
          response = run(handler);
        } catch (RuntimeException error) {
          engine.abort(proceed.ticket());
          throw error;
        }
        engine.finish(proceed.ticket(), response);
        yield response;
      }
    };
  }

  private SavedResponse run(Handler handler) {
    calls.incrementAndGet();
    if (handler.error() != null) {
      throw handler.error();
    }
    return new SavedResponse(handler.status(), handler.headers(), handler.body());
  }

  private static String header(SavedResponse response, String name) {
    return response.headers().stream().filter(h -> h.name().equalsIgnoreCase(name)).map(Header::value)
        .findFirst().orElse(null);
  }

  private static String text(SavedResponse response) {
    return new String(response.body(), UTF_8);
  }

  private static void assertProblem(SavedResponse response, Problem problem) {
    assertThat(response.status()).isEqualTo(problem.status());
    assertThat(header(response, "content-type")).isEqualTo("application/problem+json");
    assertThat(header(response, "content-language")).isEqualTo("en");
    assertThat(Json.parse(text(response))).isEqualTo(Map.of(
        "type", problem.type(), "title", problem.title(), "status", (long) problem.status(), "detail", problem.detail()));
  }

  private List<String> eventTypes() {
    return events.stream().map(e -> e.type().id()).toList();
  }

  @Test
  void aNewKeyRunsTheHandlerOneTime() throws IOException {
    SavedResponse first = send(engine(), Send.post("/orders"), Handler.created());
    assertThat(first.status()).isEqualTo(201);
    assertThat(header(first, ResponseRules.REPLAYED_HEADER.name())).isNull();
    assertThat(calls).hasValue(1);
    assertThat(eventTypes()).containsExactly("claimed", "saved");
  }

  @Test
  void aRetryGetsTheSavedResponseAndTheHandlerDoesNotRun() throws IOException {
    IdempotencyEngine engine = engine();
    send(engine, Send.post("/orders"), Handler.created());
    SavedResponse retry = send(engine, Send.post("/orders"), Handler.status(500));
    assertThat(retry.status()).isEqualTo(201);
    assertThat(text(retry)).isEqualTo("{\"id\":41}");
    assertThat(retry.headers()).containsExactly(
        new Header("content-type", "application/json"),
        new Header("location", "/orders/41"),
        new Header("idempotent-replayed", "true"));
    assertThat(calls).hasValue(1);
    assertThat(eventTypes()).containsExactly("claimed", "saved", "replayed");
  }

  @Test
  void aRetryDuringTheFirstRequestGets409() throws IOException {
    IdempotencyEngine engine = engine();
    Begin first = engine.begin(request(Send.post("/orders")));
    assertThat(first).isInstanceOf(Begin.Proceed.class);
    SavedResponse retry = send(engine, Send.post("/orders"), Handler.created());
    assertProblem(retry, Problem.IN_PROGRESS);
    assertThat(header(retry, "retry-after")).isEqualTo("1");
    assertThat(calls).hasValue(0);
  }

  @Test
  void anotherBodyGets422AfterTheFirstRequestAndDuringIt() throws IOException {
    IdempotencyEngine engine = engine();
    engine.begin(request(Send.post("/in-flight")));
    assertProblem(send(engine, Send.post("/in-flight").body("{\"qty\":2}"), Handler.created()), Problem.KEY_REUSED);
    send(engine, Send.post("/orders"), Handler.created());
    assertProblem(send(engine, Send.post("/orders").body("{\"qty\":2}"), Handler.created()), Problem.KEY_REUSED);
    assertProblem(send(engine, Send.post("/orders").query("draft=1"), Handler.created()), Problem.KEY_REUSED);
    assertThat(calls).hasValue(1);
  }

  @Test
  void aRequiredRouteRefusesARequestWithNoKey() throws IOException {
    IdempotencyEngine engine = engine(o -> o.requiredPaths(List.of("/payments")));
    assertProblem(send(engine, Send.post("/payments").key(null), Handler.created()), Problem.MISSING_KEY);
    assertThat(send(engine, Send.post("/orders").key(null), Handler.created()).status()).isEqualTo(201);
    assertThat(send(engine, Send.post("/orders").key(" \t"), Handler.created()).status()).isEqualTo(201);
    assertThat(calls).hasValue(2);
    assertThat(eventTypes()).containsExactly("missing-key");
  }

  @Test
  void requiredTrueCoversEachRoute() throws IOException {
    IdempotencyEngine engine = engine(o -> o.required(true));
    assertProblem(send(engine, Send.post("/anything").key(null), Handler.created()), Problem.MISSING_KEY);
  }

  @Test
  void aRulePredicateAndAMarkedRouteAreRequired() throws IOException {
    IdempotencyEngine engine = engine(o -> o.required((path, method) -> path.startsWith("/pay") && method.equals("POST")));
    assertProblem(send(engine, Send.post("/payments").key(null), Handler.created()), Problem.MISSING_KEY);
    assertProblem(send(engine, Send.post("/orders").key(null).withMark(), Handler.created()), Problem.MISSING_KEY);
    assertThat(send(engine, Send.post("/orders").key(null), Handler.created()).status()).isEqualTo(201);
  }

  @Test
  void eachRouteRefusesAKeyOutOfTheFormat() throws IOException {
    IdempotencyEngine engine = engine();
    for (String key : List.of("\"abc\"", "\"abcdefghijklmnop\";a=1", "\"aaaaaaaaaaaaaaaa\", \"bbbbbbbbbbbbbbbb\"")) {
      assertProblem(send(engine, Send.post("/orders").key(key), Handler.created()), Problem.INVALID_KEY);
    }
    assertThat(calls).hasValue(0);
  }

  @Test
  void aMethodOutOfTheListRunsWithNoProtection() throws IOException {
    IdempotencyEngine engine = engine();
    send(engine, Send.post("/orders").method("PUT"), Handler.created());
    send(engine, Send.post("/orders").method("PUT"), Handler.created());
    send(engine, Send.post("/orders").method("PUT").key("\"abc\""), Handler.created());
    assertThat(calls).hasValue(3);
    assertThat(events).isEmpty();
  }

  @Test
  void theMethodsOptionAddsAMethodInAnyCase() throws IOException {
    IdempotencyEngine engine = engine(o -> o.methods(List.of("post", "Put")));
    send(engine, Send.post("/orders").method("put"), Handler.created());
    SavedResponse retry = send(engine, Send.post("/orders").method("PUT"), Handler.created());
    assertThat(header(retry, "idempotent-replayed")).isEqualTo("true");
    assertThat(calls).hasValue(1);
  }

  @Test
  void aKeyIsScopedToThePrincipalTheMethodAndThePath() throws IOException {
    IdempotencyEngine engine = engine();
    send(engine, Send.post("/orders").user("alice"), Handler.created());
    send(engine, Send.post("/orders").user("bob"), Handler.created());
    send(engine, Send.post("/orders").authorization("Bearer a"), Handler.created());
    send(engine, Send.post("/orders").authorization("Bearer b"), Handler.created());
    send(engine, Send.post("/orders").method("PATCH").user("alice"), Handler.created());
    send(engine, Send.post("/orders/2").user("alice"), Handler.created());
    assertThat(calls).hasValue(6);
    send(engine, Send.post("/orders").user("alice"), Handler.created());
    send(engine, Send.post("/orders").authorization("Bearer a"), Handler.created());
    assertThat(calls).hasValue(6);
  }

  @Test
  void aServerErrorAndA408A425AndA429ReleaseTheKey() throws IOException {
    IdempotencyEngine engine = engine();
    for (int status : new int[] {500, 503, 408, 425, 429}) {
      calls.set(0);
      String path = "/orders/" + status;
      assertThat(send(engine, Send.post(path), Handler.status(status)).status()).isEqualTo(status);
      assertThat(send(engine, Send.post(path), Handler.created()).status()).isEqualTo(201);
      assertThat(calls).as("status %d", status).hasValue(2);
    }
  }

  @Test
  void anExceptionReleasesTheKeyAndGoesOnToTheCaller() throws IOException {
    IdempotencyEngine engine = engine();
    assertThatThrownBy(() -> send(engine, Send.post("/orders"), Handler.failing())).hasMessage("the handler failed");
    assertThat(send(engine, Send.post("/orders"), Handler.created()).status()).isEqualTo(201);
    assertThat(calls).hasValue(2);
    assertThat(eventTypes()).containsExactly("claimed", "released", "claimed", "saved");
  }

  @Test
  void saveServerErrorsSavesA500ButNotA429() throws IOException {
    IdempotencyEngine engine = engine(o -> o.saveServerErrors(true));
    send(engine, Send.post("/orders"), Handler.status(500));
    SavedResponse retry = send(engine, Send.post("/orders"), Handler.created());
    assertThat(retry.status()).isEqualTo(500);
    assertThat(header(retry, "idempotent-replayed")).isEqualTo("true");
    send(engine, Send.post("/limited"), Handler.status(429));
    assertThat(send(engine, Send.post("/limited"), Handler.created()).status()).isEqualTo(201);
  }

  @Test
  void a4xxOfTheHandlerIsSaved() throws IOException {
    IdempotencyEngine engine = engine();
    send(engine, Send.post("/orders"), Handler.status(404));
    SavedResponse retry = send(engine, Send.post("/orders"), Handler.created());
    assertThat(retry.status()).isEqualTo(404);
    assertThat(text(retry)).isEqualTo("status 404");
    assertThat(calls).hasValue(1);
  }

  @Test
  void aRecordExpiresAfterTheTtl() throws IOException {
    IdempotencyEngine engine = engine(o -> o.ttl(Duration.ofSeconds(2)));
    send(engine, Send.post("/orders"), Handler.created());
    clock.advance(Duration.ofSeconds(2));
    send(engine, Send.post("/orders"), Handler.created());
    assertThat(calls).hasValue(1);
    clock.advance(Duration.ofMillis(1));
    send(engine, Send.post("/orders"), Handler.created());
    assertThat(calls).hasValue(2);
  }

  @Test
  void aLockExpiresAfterLockTimeout() throws IOException {
    IdempotencyEngine engine = engine(o -> o.lockTimeout(Duration.ofSeconds(2)));
    Begin slow = engine.begin(request(Send.post("/orders")));
    clock.advance(Duration.ofMillis(2001));
    SavedResponse retry = send(engine, Send.post("/orders"), Handler.created());
    assertThat(retry.status()).isEqualTo(201);
    engine.finish(((Begin.Proceed) slow).ticket(), new SavedResponse(202, List.of(), new byte[0]));
    assertThat(send(engine, Send.post("/orders"), Handler.status(500)).status()).isEqualTo(201);
  }

  @Test
  void saveHeadersKeepsMoreHeadersButNeverSetCookie() throws IOException {
    IdempotencyEngine engine = engine(o -> o.saveHeaders(List.of("x-request-id", "Set-Cookie")));
    send(engine, Send.post("/orders"), Handler.created());
    SavedResponse retry = send(engine, Send.post("/orders"), Handler.created());
    assertThat(header(retry, "x-request-id")).isEqualTo("r-1");
    assertThat(header(retry, "set-cookie")).isNull();
  }

  @Test
  void aResponseOverMaxResponseBytesReplaysWithAnEmptyBody() throws IOException {
    IdempotencyEngine engine = engine(o -> o.maxResponseBytes(8));
    send(engine, Send.post("/orders"), Handler.created().body("123456789".getBytes(UTF_8)));
    SavedResponse retry = send(engine, Send.post("/orders"), Handler.created());
    assertThat(retry.status()).isEqualTo(201);
    assertThat(header(retry, "location")).isEqualTo("/orders/41");
    assertThat(retry.body()).isEmpty();
    send(engine, Send.post("/exact"), Handler.created().body("12345678".getBytes(UTF_8)));
    assertThat(text(send(engine, Send.post("/exact"), Handler.created()))).isEqualTo("12345678");
  }

  @Test
  void aBodyOverMaxBodyBytesPassesWithNoProtectionAndReportsTooLarge() throws IOException {
    IdempotencyEngine engine = engine(o -> o.maxBodyBytes(4));
    send(engine, Send.post("/orders"), Handler.created());
    send(engine, Send.post("/orders"), Handler.created());
    assertThat(calls).hasValue(2);
    assertThat(eventTypes()).containsExactly("too-large", "too-large");
    assertThat(events.getFirst().storeKey()).isNull();
  }

  @Test
  void aContentLengthOverTheLimitDoesNotReadTheBody() throws IOException {
    IdempotencyEngine engine = engine(o -> o.maxBodyBytes(4));
    EngineRequest request = EngineRequest.builder().method("POST").path("/orders").target("/orders")
        .key("\"" + KEY + "\"").contentLength(5).scope(() -> "anonymous")
        .body(() -> {
          throw new AssertionError("the engine read the body");
        })
        .build();
    assertThat(engine.begin(request)).isInstanceOf(Begin.Pass.class);
    assertThat(eventTypes()).containsExactly("too-large");
  }

  @Test
  void twoMultipartRequestsWithOtherBoundariesAreTheSameRequest() throws IOException {
    IdempotencyEngine engine = engine();
    send(engine, multipart("----A1b2", "1"), Handler.created());
    SavedResponse retry = send(engine, multipart("----Z9y8", "1"), Handler.created());
    assertThat(header(retry, "idempotent-replayed")).isEqualTo("true");
    assertProblem(send(engine, multipart("----Q5r6", "2"), Handler.created()), Problem.KEY_REUSED);
  }

  private static Send multipart(String boundary, String qty) {
    String body = String.join("\r\n",
        "--" + boundary, "Content-Disposition: form-data; name=\"qty\"", "", qty, "--" + boundary + "--", "");
    return Send.post("/uploads").body("multipart/form-data; boundary=" + boundary, body.getBytes(UTF_8));
  }

  @Test
  void theAnonymousScopeOnARequiredRouteIsReportedOneTime() throws IOException {
    IdempotencyEngine engine = engine(o -> o.requiredPaths(List.of("/a", "/b")));
    send(engine, Send.post("/a"), Handler.created());
    send(engine, Send.post("/b"), Handler.created());
    assertThat(eventTypes()).containsExactly("anonymous-scope", "claimed", "saved", "claimed", "saved");
  }

  @Test
  void anOptionalRouteOrAUserReportsNoAnonymousScope() throws IOException {
    IdempotencyEngine engine = engine(o -> o.requiredPaths(List.of("/a")));
    send(engine, Send.post("/optional"), Handler.created());
    send(engine, Send.post("/a").user("42"), Handler.created());
    send(engine, Send.post("/a").authorization("Bearer abc"), Handler.created());
    assertThat(eventTypes()).doesNotContain("anonymous-scope");
  }

  @Test
  void eachEventHasTheRouteAHashedStoreKeyAndADuration() throws IOException {
    IdempotencyEngine engine = engine();
    send(engine, Send.post("/orders").method("post").user("42"), Handler.created());
    IdempotencyEvent claimed = events.getFirst();
    assertThat(claimed.method()).isEqualTo("POST");
    assertThat(claimed.path()).isEqualTo("/orders");
    assertThat(claimed.storeKey()).isEqualTo("83ede6f2cc3b1ef1356c2971b23a6d68fbc567a54b54a4cc6b6bce836391f06b");
    assertThat(claimed.duration()).isGreaterThanOrEqualTo(Duration.ZERO);
    assertThat(events.get(1).storeKey()).isEqualTo(claimed.storeKey());
  }

  @Test
  void theDefaultOnEventWritesAWarningOnlyForTooLargeAndAnonymousScope() throws IOException {
    List<String> lines = new ArrayList<>();
    IdempotencyEngine engine = new IdempotencyEngine(EngineOptions.builder(store)
        .requiredPaths(List.of("/orders")).maxBodyBytes(1_000)
        .onEvent(IdempotencyEngine.warnings(lines::add)).build());
    send(engine, Send.post("/orders"), Handler.created());
    send(engine, Send.post("/big").body("x".repeat(1_001)), Handler.created());
    assertThat(lines).containsExactly(
        "[idempotency] POST /orders: a required route has the anonymous scope, so all anonymous clients share its keys. Set the scope option.",
        "[idempotency] POST /big: the body is over maxBodyBytes, so the request has no protection.");
  }

  @Test
  void theOptionsHaveTheDefaultsOfTheProtocol() {
    EngineOptions options = EngineOptions.builder(store).build();
    assertThat(options.methods()).containsExactly("POST", "PATCH");
    assertThat(options.ttl()).isEqualTo(Duration.ofHours(24));
    assertThat(options.lockTimeout()).isEqualTo(Duration.ofSeconds(60));
    assertThat(options.saveServerErrors()).isFalse();
    assertThat(options.maxBodyBytes()).isEqualTo(10L * 1024 * 1024);
    assertThat(options.maxResponseBytes()).isEqualTo(1024L * 1024);
    assertThat(options.saveHeaders()).isEmpty();
    assertThat(options.required().test("/orders", "POST")).isFalse();
  }

  @Test
  void theStoreIsRequired() {
    assertThatThrownBy(() -> EngineOptions.builder(null)).isInstanceOf(NullPointerException.class);
  }

  private static EngineRequest request(Send send) {
    return EngineRequest.builder().method(send.method()).path(send.path()).target(send.path())
        .key(send.key()).contentType(send.contentType()).scope(() -> "anonymous").body(send::body).build();
  }
}
