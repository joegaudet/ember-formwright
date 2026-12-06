package com.joegaudet.formwright.idempotency.conformance;

import com.joegaudet.formwright.idempotency.Hashing;
import com.joegaudet.formwright.idempotency.Json;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * The handler of the conformance app, as {@code conformanceHandler} of
 * packages/idempotency-conformance/src/app.ts: it counts each call for each path and answers as
 * the {@code X-Respond-*} request headers ask.
 */
@RestController
public class ConformanceController {

  private final Map<String, AtomicInteger> counts = new ConcurrentHashMap<>();

  /** Makes the controller. Spring calls it. */
  public ConformanceController() {}

  /**
   * {@code GET /_conformance/health}.
   *
   * @return {@code ok}
   */
  @GetMapping("/_conformance/health")
  public String health() {
    return "ok";
  }

  /**
   * {@code GET /_conformance/count?path=<path>}: the calls of the handler for the path.
   *
   * @param path the path
   * @param response the response
   * @throws IOException when the write fails
   */
  @GetMapping("/_conformance/count")
  public void count(@RequestParam(defaultValue = "") String path, HttpServletResponse response) throws IOException {
    AtomicInteger count = counts.get(path);
    writeJson(response, Map.of("count", count == null ? 0 : count.get()));
  }

  /**
   * Each other request: count the call, read the body, wait {@code X-Respond-Delay} ms, throw for
   * {@code X-Respond-Throw}, then answer {@code X-Respond-Status} (default 201) with a JSON body,
   * and a padding of {@code X-Respond-Size} characters.
   *
   * @param request the request
   * @param response the response
   * @throws Exception when the read fails, the wait stops, or the request asks for an exception
   */
  @RequestMapping("/**")
  public void handle(HttpServletRequest request, HttpServletResponse response) throws Exception {
    String path = request.getRequestURI();
    int count = counts.computeIfAbsent(path, key -> new AtomicInteger()).incrementAndGet();
    byte[] body = request.getInputStream().readAllBytes();
    long delay = number(request, "X-Respond-Delay", 0);
    if (delay > 0) {
      Thread.sleep(delay);
    }
    String raise = request.getHeader("X-Respond-Throw");
    if (raise != null && !raise.isEmpty()) {
      throw new IllegalStateException("X-Respond-Throw");
    }
    response.setStatus((int) number(request, "X-Respond-Status", 201));
    response.setContentType("application/json");
    response.setHeader("Location", path + "/" + count);
    response.setHeader("ETag", "\"" + count + "\"");
    response.setHeader("X-Saved", Integer.toString(count));
    response.setHeader("X-Request-Id", Integer.toString(count));
    response.addHeader("Set-Cookie", "session=" + count);
    Map<String, Object> json = new LinkedHashMap<>();
    json.put("count", count);
    json.put("method", request.getMethod());
    json.put("path", path);
    json.put("bodySha256", Hashing.sha256Hex(body));
    json.put("bodyBytes", body.length);
    json.put("padding", "x".repeat((int) number(request, "X-Respond-Size", 0)));
    writeJson(response, json);
  }

  private static long number(HttpServletRequest request, String header, long fallback) {
    String value = request.getHeader(header);
    return value == null || value.isEmpty() ? fallback : Long.parseLong(value.trim());
  }

  private static void writeJson(HttpServletResponse response, Object value) throws IOException {
    byte[] bytes = Json.write(value).getBytes(StandardCharsets.UTF_8);
    response.setContentType("application/json");
    response.setContentLength(bytes.length);
    response.getOutputStream().write(bytes);
  }
}
