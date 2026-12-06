package com.joegaudet.formwright.idempotency;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.DynamicTest.dynamicTest;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestFactory;

/**
 * Each pure part of the engine against the shared vectors in protocol/vectors. The engines of the
 * other languages load the same files. The build gives the folder in the system property
 * {@code formwright.vectors}.
 */
class VectorsTest {

  private static final Path VECTORS = Path.of(System.getProperty("formwright.vectors", "../../protocol/vectors"));

  private static Map<?, ?> load(String name) throws IOException {
    return (Map<?, ?>) Json.parse(Files.readString(VECTORS.resolve(name + ".json")));
  }

  private static Map<?, ?> map(Object value) {
    return (Map<?, ?>) value;
  }

  private static List<?> list(Object value) {
    return (List<?>) value;
  }

  private static List<Header> headers(Object pairs) {
    List<Header> out = new ArrayList<>();
    for (Object pair : list(pairs)) {
      out.add(new Header((String) list(pair).get(0), (String) list(pair).get(1)));
    }
    return out;
  }

  private static List<String> strings(Object values) {
    return list(values).stream().map(String.class::cast).toList();
  }

  private static Stream<Map<?, ?>> cases(Object value) {
    return list(value).stream().map(VectorsTest::map);
  }

  @Test
  void theFilesHaveVersion1() throws IOException {
    assertThat(Files.readString(VECTORS.resolve("../VERSION")).trim()).isEqualTo(String.valueOf(Protocol.VERSION));
  }

  @TestFactory
  Stream<DynamicTest> keys() throws IOException {
    return cases(load("keys").get("cases"))
        .map(c -> dynamicTest((String) c.get("name"), () -> {
          KeyResult result = IdempotencyKey.parse((String) c.get("header"));
          Map<?, ?> expected = map(c.get("expected"));
          assertThat(result.result()).isEqualTo(expected.get("result"));
          assertThat(result.key()).isEqualTo(expected.get("key"));
        }));
  }

  @TestFactory
  Stream<DynamicTest> storeKeys() throws IOException {
    Map<?, ?> data = load("store-key");
    Stream<DynamicTest> scopes = cases(data.get("scopes"))
        .map(c -> dynamicTest("scope: " + c.get("name"), () -> assertThat(
                Scopes.defaultScope((String) c.get("user"), (String) c.get("authorization")))
            .isEqualTo(c.get("expected"))));
    Stream<DynamicTest> keys = cases(data.get("storeKeys"))
        .map(c -> dynamicTest("store key: " + c.get("name"), () -> {
          String actual = Scopes.storeKey((String) c.get("scope"), (String) c.get("method"),
              (String) c.get("path"), (String) c.get("key"));
          assertThat(actual).isEqualTo(c.get("expected"));
          assertThat(Hashing.sha256Hex((String) c.get("input"))).isEqualTo(c.get("expected"));
        }));
    return Stream.concat(scopes, keys);
  }

  @TestFactory
  Stream<DynamicTest> fingerprints() throws IOException {
    return cases(load("fingerprint").get("cases"))
        .map(c -> dynamicTest((String) c.get("name"), () -> {
          byte[] body = c.get("bodyBase64") instanceof String base64
              ? Base64.getDecoder().decode(base64)
              : ((String) c.get("body")).getBytes(StandardCharsets.UTF_8);
          String contentType = (String) c.get("contentType");
          Map<?, ?> expected = map(c.get("expected"));
          assertThat(Fingerprint.of((String) c.get("method"), (String) c.get("target"), contentType, body))
              .isEqualTo(expected.get("fingerprint"));
          var parts = Multipart.boundaryOf(contentType).flatMap(boundary -> Multipart.split(body, boundary));
          assertThat(parts.isPresent() ? "multipart" : "raw").isEqualTo(expected.get("canonical"));
          if (parts.isPresent()) {
            List<String> digests = parts.get().stream()
                .map(part -> Hashing.sha256Hex(body, part.start(), part.length()))
                .toList();
            assertThat(digests).isEqualTo(expected.get("partDigests"));
          }
        }));
  }

  @Test
  void theReplayHeader() throws IOException {
    List<?> expected = list(load("response").get("replayHeader"));
    assertThat(List.of(ResponseRules.REPLAYED_HEADER.name(), ResponseRules.REPLAYED_HEADER.value()))
        .isEqualTo(expected);
  }

  @Test
  void theDefaults() throws IOException {
    Map<?, ?> data = load("response");
    Map<?, ?> defaults = map(data.get("defaults"));
    assertThat(Defaults.METHODS).isEqualTo(defaults.get("methods"));
    assertThat(Defaults.TTL).isEqualTo(Duration.ofSeconds(((Number) defaults.get("ttlSeconds")).longValue()));
    assertThat(Defaults.LOCK_TIMEOUT)
        .isEqualTo(Duration.ofSeconds(((Number) defaults.get("lockTimeoutSeconds")).longValue()));
    assertThat(Defaults.MAX_BODY_BYTES).isEqualTo(((Number) defaults.get("maxBodyBytes")).longValue());
    assertThat(Defaults.MAX_RESPONSE_BYTES).isEqualTo(((Number) defaults.get("maxResponseBytes")).longValue());
    assertThat(ResponseRules.SAVED_HEADERS).isEqualTo(data.get("savedHeaders"));
    assertThat(ResponseRules.NEVER_SAVED_HEADERS).isEqualTo(data.get("neverSaved"));
  }

  @TestFactory
  Stream<DynamicTest> statuses() throws IOException {
    return cases(load("response").get("statuses"))
        .map(c -> dynamicTest("status " + c.get("status") + ", saveServerErrors " + c.get("saveServerErrors"),
            () -> assertThat(ResponseRules.saveDecision(((Number) c.get("status")).intValue(),
                    (Boolean) c.get("saveServerErrors")).id())
                .isEqualTo(c.get("expected"))));
  }

  @TestFactory
  Stream<DynamicTest> savedHeaders() throws IOException {
    return cases(load("response").get("headers"))
        .map(c -> dynamicTest("headers: " + c.get("name"), () -> assertThat(
                ResponseRules.savedHeaders(headers(c.get("headers")), strings(c.get("saveHeaders"))))
            .isEqualTo(headers(c.get("expected")))));
  }

  @TestFactory
  Stream<DynamicTest> bodies() throws IOException {
    return cases(load("response").get("bodies"))
        .map(c -> dynamicTest("body: " + c.get("name"), () -> assertThat(
                ResponseRules.fitsResponseLimit(((Number) c.get("bodyBytes")).longValue(),
                    ((Number) c.get("maxResponseBytes")).longValue()) ? "kept" : "empty")
            .isEqualTo(c.get("expected"))));
  }

  @TestFactory
  Stream<DynamicTest> problems() throws IOException {
    Map<?, ?> data = load("problems");
    return cases(data.get("problems"))
        .map(p -> dynamicTest((String) p.get("name"), () -> {
          SavedResponse response = Problem.fromId((String) p.get("name")).response();
          assertThat(response.status()).isEqualTo(((Number) p.get("status")).intValue());
          Map<String, Object> expectedHeaders = new LinkedHashMap<>();
          map(data.get("headers")).forEach((k, v) -> expectedHeaders.put(((String) k).toLowerCase(Locale.ROOT), v));
          map(p.get("headers")).forEach((k, v) -> expectedHeaders.put(((String) k).toLowerCase(Locale.ROOT), v));
          Map<String, Object> actualHeaders = new LinkedHashMap<>();
          response.headers().forEach(h -> actualHeaders.put(h.name(), h.value()));
          assertThat(actualHeaders).isEqualTo(expectedHeaders);
          assertThat(Json.parse(new String(response.body(), StandardCharsets.UTF_8))).isEqualTo(p.get("body"));
        }));
  }
}
