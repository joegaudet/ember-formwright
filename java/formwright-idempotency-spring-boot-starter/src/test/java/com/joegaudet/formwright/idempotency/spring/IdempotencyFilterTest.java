package com.joegaudet.formwright.idempotency.spring;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.endsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.joegaudet.formwright.idempotency.EngineOptions;
import com.joegaudet.formwright.idempotency.Fingerprint;
import com.joegaudet.formwright.idempotency.IdempotencyEngine;
import com.joegaudet.formwright.idempotency.IdempotencyEvent;
import com.joegaudet.formwright.idempotency.MemoryStore;
import com.joegaudet.formwright.idempotency.Scopes;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The two filters around a Spring MVC controller, in MockMvc. */
class IdempotencyFilterTest {

  private static final String ORDER = "{\"sku\":\"TBL-OAK-180\",\"qty\":1}";

  @RestController
  static class OrdersController {

    final AtomicInteger calls = new AtomicInteger();

    @PostMapping("/orders")
    ResponseEntity<String> create(@RequestBody String body) {
      int count = calls.incrementAndGet();
      return ResponseEntity.status(HttpStatus.CREATED)
          .header("Location", "/orders/" + count)
          .header("Set-Cookie", "session=" + count)
          .header("X-Saved", Integer.toString(count))
          .contentType(MediaType.APPLICATION_JSON)
          .body("{\"id\":" + count + ",\"order\":" + body + "}");
    }

    @PostMapping("/status/{status}")
    ResponseEntity<String> status(@PathVariable int status) {
      calls.incrementAndGet();
      return ResponseEntity.status(status).body("{}");
    }

    @PostMapping("/fail")
    String fail() {
      calls.incrementAndGet();
      throw new IllegalStateException("The handler failed");
    }

    @PostMapping("/large")
    String large() {
      calls.incrementAndGet();
      return "x".repeat(2_000);
    }

    Runnable afterStream = () -> {};

    @PostMapping("/stream")
    void stream(HttpServletResponse response) throws IOException {
      calls.incrementAndGet();
      response.setStatus(201);
      response.setHeader("Location", "/orders/streamed");
      response.getOutputStream().write("x".repeat(2_000).getBytes(UTF_8));
      response.getOutputStream().flush();
      afterStream.run();
    }

    @PostMapping("/form")
    String form(@RequestParam String sku, @RequestParam int qty) {
      return calls.incrementAndGet() + ":" + sku + ":" + qty;
    }

    @PutMapping("/orders/{id}")
    String replace(@PathVariable int id) {
      return Integer.toString(calls.incrementAndGet());
    }

    @PostMapping("/payments")
    @Idempotent
    String pay() {
      return Integer.toString(calls.incrementAndGet());
    }
  }

  @RestController
  @Idempotent
  static class RefundsController {

    @PostMapping("/refunds")
    String refund() {
      return "refunded";
    }
  }

  private final OrdersController orders = new OrdersController();
  private final MemoryStore store = new MemoryStore();
  private final List<IdempotencyEvent> events = new CopyOnWriteArrayList<>();
  private final MockMvc mvc = mvc(EngineOptions.builder(store).requiredPaths(List.of("/required")));

  private MockMvc mvc(EngineOptions.Builder options) {
    IdempotencyEngine engine = new IdempotencyEngine(options.onEvent(events::add).build());
    return MockMvcBuilders.standaloneSetup(orders, new RefundsController())
        .addFilters(new IdempotencyBodyFilter(engine, null),
            new IdempotencyFilter(engine, request -> request.getHeader("X-User"), null))
        .build();
  }

  private static String newKey() {
    return UUID.randomUUID().toString();
  }

  private static MockHttpServletRequestBuilder order(String key) {
    return post("/orders").header("Idempotency-Key", "\"" + key + "\"").contentType(MediaType.APPLICATION_JSON)
        .content(ORDER);
  }

  @Test
  void aRetryGetsTheSavedResponseAndTheHandlerRunsOneTime() throws Exception {
    String key = newKey();
    MvcResult first = mvc.perform(order(key))
        .andExpect(status().isCreated())
        .andExpect(header().string("Location", "/orders/1"))
        .andExpect(header().string("Set-Cookie", "session=1"))
        .andExpect(header().doesNotExist("Idempotent-Replayed"))
        .andReturn();
    mvc.perform(order(key))
        .andExpect(status().isCreated())
        .andExpect(header().string("Location", "/orders/1"))
        .andExpect(header().string("Content-Type", "application/json"))
        .andExpect(header().string("Idempotent-Replayed", "true"))
        .andExpect(header().doesNotExist("Set-Cookie"))
        .andExpect(header().doesNotExist("X-Saved"))
        .andExpect(content().string(first.getResponse().getContentAsString()));
    assertThat(orders.calls).hasValue(1);
    assertThat(events).extracting(IdempotencyEvent::type).containsExactly(
        IdempotencyEvent.Type.CLAIMED, IdempotencyEvent.Type.SAVED, IdempotencyEvent.Type.REPLAYED);
  }

  @Test
  void aKeyWithAnotherBodyGets422() throws Exception {
    String key = newKey();
    mvc.perform(order(key)).andExpect(status().isCreated());
    mvc.perform(order(key).content("{\"sku\":\"TBL-OAK-180\",\"qty\":2}"))
        .andExpect(status().is(422))
        .andExpect(header().string("Content-Type", "application/problem+json"))
        .andExpect(header().string("Content-Language", "en"))
        .andExpect(jsonPath("$.status").value(422));
  }

  @Test
  void aRetryDuringTheFirstRequestGets409() throws Exception {
    String key = newKey();
    store.claim(Scopes.storeKey(Scopes.ANONYMOUS, "POST", "/orders", key),
        Fingerprint.of("POST", "/orders", "application/json", ORDER.getBytes(UTF_8)), Duration.ofSeconds(60));
    mvc.perform(order(key))
        .andExpect(status().isConflict())
        .andExpect(header().string("Retry-After", "1"))
        .andExpect(jsonPath("$.type").value(endsWith("#in-progress")));
    assertThat(orders.calls).hasValue(0);
  }

  @Test
  void aKeyOutOfTheFormatGets400() throws Exception {
    mvc.perform(order("short")).andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.title").value("Idempotency-Key is not valid"));
  }

  @Test
  void aRequiredPathRefusesARequestWithNoKey() throws Exception {
    mvc.perform(post("/required")).andExpect(status().isBadRequest())
        .andExpect(jsonPath("$.type").value(endsWith("#missing-key")));
  }

  @Test
  void anIdempotentMethodOrControllerRefusesARequestWithNoKey() throws Exception {
    mvc.perform(post("/payments")).andExpect(status().isBadRequest());
    mvc.perform(post("/refunds")).andExpect(status().isBadRequest());
    mvc.perform(post("/payments").header("Idempotency-Key", newKey())).andExpect(status().isOk());
    assertThat(orders.calls).hasValue(1);
  }

  @Test
  void aPathThatIsNotRequiredRunsEachRequestWithNoKey() throws Exception {
    mvc.perform(post("/orders").contentType(MediaType.APPLICATION_JSON).content(ORDER)).andExpect(status().isCreated());
    mvc.perform(post("/orders").contentType(MediaType.APPLICATION_JSON).content(ORDER)).andExpect(status().isCreated());
    assertThat(orders.calls).hasValue(2);
  }

  @Test
  void aPutHasNoProtectionWithTheDefaultMethods() throws Exception {
    String key = newKey();
    mvc.perform(put("/orders/1").header("Idempotency-Key", key)).andExpect(content().string("1"));
    mvc.perform(put("/orders/1").header("Idempotency-Key", key)).andExpect(content().string("2"));
  }

  @Test
  void aServerErrorReleasesTheKeyAndAClientErrorIsSaved() throws Exception {
    String failed = newKey();
    mvc.perform(post("/status/503").header("Idempotency-Key", failed)).andExpect(status().isServiceUnavailable());
    mvc.perform(post("/status/503").header("Idempotency-Key", failed)).andExpect(status().isServiceUnavailable())
        .andExpect(header().doesNotExist("Idempotent-Replayed"));
    String missing = newKey();
    mvc.perform(post("/status/404").header("Idempotency-Key", missing)).andExpect(status().isNotFound());
    mvc.perform(post("/status/404").header("Idempotency-Key", missing))
        .andExpect(header().string("Idempotent-Replayed", "true"));
    assertThat(orders.calls).hasValue(3);
  }

  @Test
  void anExceptionOfTheHandlerReleasesTheKey() throws Exception {
    String key = newKey();
    assertThatThrownBy(() -> mvc.perform(post("/fail").header("Idempotency-Key", key)))
        .hasRootCauseMessage("The handler failed");
    assertThatThrownBy(() -> mvc.perform(post("/fail").header("Idempotency-Key", key)))
        .hasRootCauseMessage("The handler failed");
    assertThat(orders.calls).hasValue(2);
    assertThat(events).extracting(IdempotencyEvent::type).contains(IdempotencyEvent.Type.RELEASED);
  }

  @Test
  void theScopeSeparatesTheUsers() throws Exception {
    String key = newKey();
    mvc.perform(order(key).header("X-User", "alice")).andExpect(header().string("Location", "/orders/1"));
    mvc.perform(order(key).header("X-User", "bob")).andExpect(header().string("Location", "/orders/2"));
    mvc.perform(order(key).header("X-User", "alice")).andExpect(header().string("Location", "/orders/1"))
        .andExpect(header().string("Idempotent-Replayed", "true"));
  }

  @Test
  void aFormGivesItsParametersToTheHandlerAndGetsAReplay() throws Exception {
    String key = newKey();
    MockHttpServletRequestBuilder form = post("/form").header("Idempotency-Key", key)
        .contentType(MediaType.APPLICATION_FORM_URLENCODED).content("sku=TBL-OAK-180&qty=1");
    mvc.perform(form).andExpect(content().string("1:TBL-OAK-180:1"));
    mvc.perform(form).andExpect(content().string("1:TBL-OAK-180:1"))
        .andExpect(header().string("Idempotent-Replayed", "true"));
  }

  @Test
  void aBodyOverTheLimitIsSavedBeforeItGoesToTheClient() throws Exception {
    MockMvc custom = mvc(EngineOptions.builder(store).maxResponseBytes(1_024));
    List<IdempotencyEvent.Type> whenSent = new ArrayList<>();
    orders.afterStream = () -> events.forEach(event -> whenSent.add(event.type()));
    String key = newKey();
    custom.perform(post("/stream").header("Idempotency-Key", key)).andExpect(status().isCreated())
        .andExpect(content().string("x".repeat(2_000)));
    assertThat(whenSent).containsExactly(IdempotencyEvent.Type.CLAIMED, IdempotencyEvent.Type.SAVED);
    custom.perform(post("/stream").header("Idempotency-Key", key)).andExpect(status().isCreated())
        .andExpect(header().string("Idempotent-Replayed", "true"))
        .andExpect(header().string("Location", "/orders/streamed"))
        .andExpect(content().string(""));
    assertThat(orders.calls).hasValue(1);
    assertThat(events).extracting(IdempotencyEvent::type).containsExactly(
        IdempotencyEvent.Type.CLAIMED, IdempotencyEvent.Type.SAVED, IdempotencyEvent.Type.REPLAYED);
  }

  @Test
  void theOptionsChangeTheRules() throws Exception {
    MockMvc custom = mvc(EngineOptions.builder(store).maxBodyBytes(16).maxResponseBytes(1_024)
        .saveHeaders(List.of("X-Saved")));
    String key = newKey();
    custom.perform(order(key)).andExpect(status().isCreated());
    custom.perform(order(key)).andExpect(status().isCreated()).andExpect(header().string("Location", "/orders/2"));
    assertThat(events).extracting(IdempotencyEvent::type).containsOnly(IdempotencyEvent.Type.TOO_LARGE);

    events.clear();
    String small = newKey();
    custom.perform(post("/large").header("Idempotency-Key", small)).andExpect(status().isOk());
    custom.perform(post("/large").header("Idempotency-Key", small)).andExpect(status().isOk())
        .andExpect(header().string("Idempotent-Replayed", "true"))
        .andExpect(content().string(""));

    MockMvc saved = mvc(EngineOptions.builder(store).saveHeaders(List.of("X-Saved")));
    String kept = newKey();
    saved.perform(order(kept)).andExpect(header().string("X-Saved", "4"));
    saved.perform(order(kept)).andExpect(header().string("X-Saved", "4"))
        .andExpect(header().doesNotExist("Set-Cookie"));
  }
}
