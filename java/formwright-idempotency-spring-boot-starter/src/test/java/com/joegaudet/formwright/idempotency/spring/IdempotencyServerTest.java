package com.joegaudet.formwright.idempotency.spring;

import static com.joegaudet.formwright.idempotency.spring.TestServer.post;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import com.joegaudet.formwright.idempotency.Hashing;
import com.joegaudet.formwright.idempotency.IdempotencyEvent;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

/**
 * The starter in a Spring Boot app on Tomcat, with Spring Security: the auto-configuration, the
 * error dispatch, async handlers, forms, multipart bodies and the principal as the scope.
 */
class IdempotencyServerTest {

  @RestController
  static class Controller {

    final Map<String, AtomicInteger> counts = new ConcurrentHashMap<>();

    int count(String name) {
      return counts.computeIfAbsent(name, n -> new AtomicInteger()).incrementAndGet();
    }

    int calls(String name) {
      AtomicInteger count = counts.get(name);
      return count == null ? 0 : count.get();
    }

    @PostMapping("/json/{name}")
    ResponseEntity<Map<String, Object>> json(@PathVariable String name, @RequestBody Map<String, Object> body) {
      int count = count(name);
      return ResponseEntity.status(HttpStatus.CREATED).header("Location", "/json/" + name + "/" + count)
          .body(Map.of("count", count, "order", body));
    }

    @PostMapping("/raw/{name}")
    Map<String, Object> raw(@PathVariable String name, @RequestBody byte[] body) {
      return Map.of("count", count(name), "bytes", body.length, "sha256", Hashing.sha256Hex(body));
    }

    @PostMapping("/form/{name}")
    String form(@PathVariable String name, @RequestParam String sku, @RequestParam int qty) {
      return count(name) + ":" + sku + ":" + qty;
    }

    @PostMapping("/upload/{name}")
    String upload(@PathVariable String name, @RequestParam String sku, @RequestParam MultipartFile note)
        throws Exception {
      return count(name) + ":" + sku + ":" + note.getOriginalFilename() + ":" + new String(note.getBytes(), UTF_8);
    }

    @PostMapping("/missing/{name}")
    String missing(@PathVariable String name) {
      count(name);
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No such order");
    }

    @PostMapping("/unavailable/{name}")
    String unavailable(@PathVariable String name) {
      count(name);
      throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
    }

    @PostMapping("/boom/{name}")
    String boom(@PathVariable String name) {
      count(name);
      throw new IllegalStateException("boom");
    }

    @PostMapping("/async/{name}")
    Callable<ResponseEntity<String>> async(@PathVariable String name) {
      return () -> {
        Thread.sleep(50);
        return ResponseEntity.status(HttpStatus.CREATED).body("async " + count(name));
      };
    }

    @PostMapping("/slow/{name}")
    String slow(@PathVariable String name) throws InterruptedException {
      Thread.sleep(1_500);
      return "slow " + count(name);
    }

    @PostMapping("/large/{name}")
    String large(@PathVariable String name) {
      return count(name) + "x".repeat(2_000);
    }

    @PostMapping("/payments/{name}")
    @Idempotent
    String pay(@PathVariable String name) {
      return "paid " + count(name);
    }
  }

  @SpringBootConfiguration
  @EnableAutoConfiguration
  @Import(Controller.class)
  static class App {

    static final List<IdempotencyEvent> EVENTS = new CopyOnWriteArrayList<>();

    @Bean
    SecurityFilterChain security(HttpSecurity http) throws Exception {
      return http.csrf(AbstractHttpConfigurer::disable)
          .authorizeHttpRequests(requests -> requests.anyRequest().permitAll())
          .httpBasic(Customizer.withDefaults())
          .build();
    }

    @Bean
    UserDetailsService users() {
      return new InMemoryUserDetailsManager(
          User.withUsername("alice").password("{noop}secret").roles("USER").build(),
          User.withUsername("bob").password("{noop}secret").roles("USER").build());
    }

    @Bean
    IdempotencyEventListener recordEvents() {
      return EVENTS::add;
    }
  }

  private static TestServer server;
  private static Controller controller;

  @BeforeAll
  static void start() throws Exception {
    server = new TestServer(App.class, "formwright.idempotency.max-response-bytes=1KB");
    controller = server.context().getBean(Controller.class);
  }

  @AfterAll
  static void stop() {
    server.close();
  }

  private static String newKey() {
    return UUID.randomUUID().toString();
  }

  private static String newName() {
    return UUID.randomUUID().toString().substring(0, 8);
  }

  private static void assertReplay(HttpResponse<String> retry, HttpResponse<String> first) {
    assertThat(retry.statusCode()).isEqualTo(first.statusCode());
    assertThat(retry.body()).isEqualTo(first.body());
    assertThat(retry.headers().firstValue("Idempotent-Replayed")).hasValue("true");
  }

  @Test
  void aJsonRequestGetsAReplay() throws Exception {
    String name = newName();
    TestServer.Send send = post("/json/" + name).key(newKey());
    HttpResponse<String> first = server.send(send);
    assertThat(first.statusCode()).isEqualTo(201);
    assertThat(first.headers().firstValue("Idempotent-Replayed")).isEmpty();
    HttpResponse<String> retry = server.send(send);
    assertReplay(retry, first);
    assertThat(retry.headers().firstValue("Location")).isEqualTo(first.headers().firstValue("Location"));
    assertThat(retry.headers().firstValue("Content-Type")).hasValue("application/json");
    assertThat(controller.calls(name)).isEqualTo(1);
  }

  @Test
  void theHandlerGetsTheBodyThatTheMiddlewareHashed() throws Exception {
    byte[] body = "{\"note\":\"café\"}".getBytes(UTF_8);
    HttpResponse<String> response = server.send(post("/raw/" + newName()).key(newKey()).body("application/json", body));
    assertThat(response.body()).contains("\"bytes\":" + body.length).contains(Hashing.sha256Hex(body));
  }

  @Test
  void aFormGivesItsParametersToTheHandler() throws Exception {
    String name = newName();
    String key = newKey();
    HttpResponse<String> first = server.send(post("/form/" + name).key(key)
        .body("application/x-www-form-urlencoded", "sku=TBL-OAK-180&qty=1"));
    assertThat(first.body()).isEqualTo("1:TBL-OAK-180:1");
    assertReplay(server.send(post("/form/" + name).key(key)
        .body("application/x-www-form-urlencoded", "sku=TBL-OAK-180&qty=1")), first);
    assertThat(server.send(post("/form/" + name).key(key)
        .body("application/x-www-form-urlencoded", "sku=TBL-OAK-180&qty=2")).statusCode()).isEqualTo(422);
  }

  private static String multipart(String boundary, String qty) {
    return String.join("\r\n",
        "--" + boundary,
        "Content-Disposition: form-data; name=\"sku\"",
        "",
        "TBL-OAK-180",
        "--" + boundary,
        "Content-Disposition: form-data; name=\"qty\"",
        "",
        qty,
        "--" + boundary,
        "Content-Disposition: form-data; name=\"note\"; filename=\"note.txt\"",
        "Content-Type: text/plain",
        "",
        "Deliver after 5 pm.",
        "--" + boundary + "--",
        "");
  }

  @Test
  void aMultipartBodyGivesItsPartsToTheHandlerAndAnotherBoundaryIsTheSameRequest() throws Exception {
    String name = newName();
    String key = newKey();
    HttpResponse<String> first = server.send(post("/upload/" + name).key(key)
        .body("multipart/form-data; boundary=AaB03x", multipart("AaB03x", "1")));
    assertThat(first.body()).isEqualTo("1:TBL-OAK-180:note.txt:Deliver after 5 pm.");
    assertReplay(server.send(post("/upload/" + name).key(key)
        .body("multipart/form-data; boundary=ZzY98w", multipart("ZzY98w", "1"))), first);
    assertThat(server.send(post("/upload/" + name).key(key)
        .body("multipart/form-data; boundary=Q5r6S7", multipart("Q5r6S7", "2"))).statusCode()).isEqualTo(422);
    assertThat(controller.calls(name)).isEqualTo(1);
  }

  @Test
  void anErrorPageOfAClientErrorIsSavedWithItsBody() throws Exception {
    String name = newName();
    TestServer.Send send = post("/missing/" + name).key(newKey());
    HttpResponse<String> first = server.send(send);
    assertThat(first.statusCode()).isEqualTo(404);
    assertThat(first.body()).contains("\"status\":404");
    assertReplay(server.send(send), first);
    assertThat(controller.calls(name)).isEqualTo(1);
  }

  @Test
  void anErrorPageOfAServerErrorReleasesTheKey() throws Exception {
    String name = newName();
    TestServer.Send send = post("/unavailable/" + name).key(newKey());
    assertThat(server.send(send).statusCode()).isEqualTo(503);
    HttpResponse<String> retry = server.send(send);
    assertThat(retry.statusCode()).isEqualTo(503);
    assertThat(retry.headers().firstValue("Idempotent-Replayed")).isEmpty();
    assertThat(controller.calls(name)).isEqualTo(2);
  }

  @Test
  void anExceptionOfTheHandlerReleasesTheKey() throws Exception {
    String name = newName();
    TestServer.Send send = post("/boom/" + name).key(newKey());
    assertThat(server.send(send).statusCode()).isEqualTo(500);
    assertThat(server.send(send).statusCode()).isEqualTo(500);
    assertThat(controller.calls(name)).isEqualTo(2);
  }

  @Test
  void anAsyncHandlerGetsAReplay() throws Exception {
    String name = newName();
    TestServer.Send send = post("/async/" + name).key(newKey());
    HttpResponse<String> first = server.send(send);
    assertThat(first.statusCode()).isEqualTo(201);
    assertThat(first.body()).isEqualTo("async 1");
    assertReplay(server.send(send), first);
    assertThat(controller.calls(name)).isEqualTo(1);
  }

  @Test
  void aRetryDuringTheFirstRequestGets409() throws Exception {
    String name = newName();
    TestServer.Send send = post("/slow/" + name).key(newKey());
    CompletableFuture<HttpResponse<String>> first = CompletableFuture.supplyAsync(() -> {
      try {
        return server.send(send);
      } catch (Exception e) {
        throw new IllegalStateException(e);
      }
    });
    Thread.sleep(500);
    HttpResponse<String> during = server.send(send);
    assertThat(during.statusCode()).isEqualTo(409);
    assertThat(during.headers().firstValue("Retry-After")).hasValue("1");
    assertThat(first.get().statusCode()).isEqualTo(200);
    assertReplay(server.send(send), first.get());
  }

  @Test
  void aResponseOverMaxResponseBytesReplaysAnEmptyBody() throws Exception {
    TestServer.Send send = post("/large/" + newName()).key(newKey());
    HttpResponse<String> first = server.send(send);
    assertThat(first.body()).hasSize(2_001);
    HttpResponse<String> retry = server.send(send);
    assertThat(retry.statusCode()).isEqualTo(200);
    assertThat(retry.headers().firstValue("Idempotent-Replayed")).hasValue("true");
    assertThat(retry.body()).isEmpty();
  }

  @Test
  void theSpringSecurityPrincipalIsTheScope() throws Exception {
    String name = newName();
    String key = newKey();
    HttpResponse<String> alice = server.send(post("/json/" + name).key(key).user("alice"));
    HttpResponse<String> bob = server.send(post("/json/" + name).key(key).user("bob"));
    assertThat(bob.headers().firstValue("Idempotent-Replayed")).isEmpty();
    assertReplay(server.send(post("/json/" + name).key(key).user("alice")), alice);
    HttpResponse<String> token = server.send(post("/json/" + name).key(key).header("Authorization", "Bearer token-a"));
    assertThat(token.headers().firstValue("Idempotent-Replayed")).isEmpty();
    assertReplay(server.send(post("/json/" + name).key(key).header("Authorization", "Bearer token-a")), token);
    assertThat(controller.calls(name)).isEqualTo(3);
  }

  @Test
  void anIdempotentMethodNeedsAKeyAndReportsTheAnonymousScopeOneTime() throws Exception {
    String name = newName();
    HttpResponse<String> refused = server.send(post("/payments/" + name));
    assertThat(refused.statusCode()).isEqualTo(400);
    assertThat(refused.headers().firstValue("Content-Type")).hasValue("application/problem+json");
    assertThat(server.send(post("/payments/" + name).key(newKey())).body()).isEqualTo("paid 1");
    assertThat(server.send(post("/payments/" + name).key(newKey())).body()).isEqualTo("paid 2");
    assertThat(App.EVENTS).filteredOn(event -> event.type() == IdempotencyEvent.Type.ANONYMOUS_SCOPE).hasSize(1);
    assertThat(server.send(post("/json/" + name)).statusCode()).isEqualTo(201);
  }
}
