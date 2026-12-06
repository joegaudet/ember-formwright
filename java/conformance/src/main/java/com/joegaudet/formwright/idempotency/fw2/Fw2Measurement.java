package com.joegaudet.formwright.idempotency.fw2;

import com.joegaudet.formwright.idempotency.spring.IdempotencyEventListener;
import java.io.ByteArrayOutputStream;
import java.lang.management.ManagementFactory;
import java.lang.management.MemoryPoolMXBean;
import java.lang.management.MemoryType;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.springframework.boot.SpringBootConfiguration;
import org.springframework.boot.SpringBootVersion;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * FW-2 of the plan: one multipart/form-data POST of 10 MiB to a Spring MVC handler that takes a
 * {@link MultipartFile}, with and with no {@code Idempotency-Key}. It prints the median time, the
 * bytes that the JVM allocates for each request, and the peak heap of each request. Run it with
 * {@code ./gradlew :conformance:fw2}.
 */
public final class Fw2Measurement {

  private static final int BODY_BYTES = 10 * 1024 * 1024;
  private static final String BOUNDARY = "----FormBoundaryFw2Measurement";

  private Fw2Measurement() {}

  /** The app: one upload handler and the starter with each default. */
  @SpringBootConfiguration
  @EnableAutoConfiguration(excludeName = {
      "org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration",
      "org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration"})
  @RestController
  public static class App {

    /** Makes the app. Spring calls it. */
    public App() {}

    /**
     * The handler.
     *
     * @param file the file part
     * @return the size of the file
     */
    @PostMapping("/upload")
    public String upload(@RequestParam MultipartFile file) {
      return Long.toString(file.getSize());
    }

    /**
     * No log line for the events.
     *
     * @return the listener
     */
    @Bean
    public IdempotencyEventListener quiet() {
      return event -> { };
    }
  }

  /**
   * Runs the measurement.
   *
   * @param args {@code [requests]}, 20 by default
   * @throws Exception when a request fails
   */
  public static void main(String[] args) throws Exception {
    int requests = args.length > 0 ? Integer.parseInt(args[0]) : 20;
    ConfigurableApplicationContext context = new SpringApplicationBuilder(App.class).properties(
        "server.port=0",
        "server.address=127.0.0.1",
        "spring.main.banner-mode=off",
        "logging.level.root=warn",
        "spring.servlet.multipart.max-file-size=20MB",
        "spring.servlet.multipart.max-request-size=20MB").run();
    String url = "http://127.0.0.1:" + context.getEnvironment().getProperty("local.server.port") + "/upload";
    byte[] body = body();
    try (HttpClient client = HttpClient.newHttpClient()) {
      for (int i = 0; i < 5; i++) {
        send(client, url, body, null);
        send(client, url, body, UUID.randomUUID().toString());
      }
      Result without = measure(client, url, body, false, requests);
      Result with = measure(client, url, body, true, requests);
      System.out.printf("FW-2 Spring Boot %s, body %d bytes, %d requests of each kind%n",
          SpringBootVersion.getVersion(), body.length, requests);
      System.out.printf("no key:   median %.1f ms, allocated %.1f MiB, peak heap %.1f MiB%n",
          without.medianMillis(), without.allocatedMib(), without.peakHeapMib());
      System.out.printf("with key: median %.1f ms, allocated %.1f MiB, peak heap %.1f MiB%n",
          with.medianMillis(), with.allocatedMib(), with.peakHeapMib());
      System.out.printf("added:    %.1f ms, %.1f MiB allocated, %.1f MiB peak heap%n",
          with.medianMillis() - without.medianMillis(), with.allocatedMib() - without.allocatedMib(),
          with.peakHeapMib() - without.peakHeapMib());
    } finally {
      context.close();
    }
  }

  private record Result(double medianMillis, double allocatedMib, double peakHeapMib) {}

  private static Result measure(HttpClient client, String url, byte[] body, boolean key, int requests)
      throws Exception {
    double[] times = new double[requests];
    double allocated = 0;
    double peak = 0;
    com.sun.management.ThreadMXBean threads = (com.sun.management.ThreadMXBean) ManagementFactory.getThreadMXBean();
    List<MemoryPoolMXBean> heap = ManagementFactory.getMemoryPoolMXBeans().stream()
        .filter(pool -> pool.getType() == MemoryType.HEAP).toList();
    for (int i = 0; i < requests; i++) {
      System.gc();
      long before = used(heap);
      heap.forEach(MemoryPoolMXBean::resetPeakUsage);
      long allocatedBefore = threads.getTotalThreadAllocatedBytes();
      long start = System.nanoTime();
      send(client, url, body, key ? UUID.randomUUID().toString() : null);
      times[i] = (System.nanoTime() - start) / 1e6;
      allocated += threads.getTotalThreadAllocatedBytes() - allocatedBefore;
      long peakUsed = heap.stream().mapToLong(pool -> pool.getPeakUsage().getUsed()).sum();
      peak = Math.max(peak, peakUsed - before);
    }
    Arrays.sort(times);
    return new Result(times[requests / 2], allocated / requests / 1024 / 1024, peak / 1024 / 1024);
  }

  private static long used(List<MemoryPoolMXBean> heap) {
    return heap.stream().mapToLong(pool -> pool.getUsage().getUsed()).sum();
  }

  private static void send(HttpClient client, String url, byte[] body, String key) throws Exception {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url))
        .header("Content-Type", "multipart/form-data; boundary=" + BOUNDARY)
        .POST(HttpRequest.BodyPublishers.ofByteArray(body));
    if (key != null) {
      request.header("Idempotency-Key", "\"" + key + "\"");
    }
    HttpResponse<String> response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    if (response.statusCode() != 200) {
      throw new IllegalStateException("The upload got " + response.statusCode() + ": " + response.body());
    }
  }

  /** A multipart body of exactly 10 MiB: a text field and one file. */
  private static byte[] body() {
    byte[] head = ("--" + BOUNDARY + "\r\nContent-Disposition: form-data; name=\"sku\"\r\n\r\nTBL-OAK-180\r\n--"
        + BOUNDARY + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"photo.bin\"\r\n"
        + "Content-Type: application/octet-stream\r\n\r\n").getBytes(StandardCharsets.US_ASCII);
    byte[] tail = ("\r\n--" + BOUNDARY + "--\r\n").getBytes(StandardCharsets.US_ASCII);
    byte[] file = new byte[BODY_BYTES - head.length - tail.length];
    for (int i = 0; i < file.length; i++) {
      file[i] = (byte) (i * 31 + 7);
    }
    ByteArrayOutputStream out = new ByteArrayOutputStream(BODY_BYTES);
    out.writeBytes(head);
    out.writeBytes(file);
    out.writeBytes(tail);
    return out.toByteArray();
  }
}
