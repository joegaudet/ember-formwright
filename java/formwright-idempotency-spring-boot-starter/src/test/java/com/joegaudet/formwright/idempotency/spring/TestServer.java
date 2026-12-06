package com.joegaudet.formwright.idempotency.spring;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;

/** An app on a real Tomcat on a free port, and an HTTP client for it. */
final class TestServer implements AutoCloseable {

  private final ConfigurableApplicationContext context;
  private final HttpClient client = HttpClient.newHttpClient();
  private final String base;

  TestServer(Class<?> app, String... properties) throws IOException {
    Path database = Files.createTempFile("formwright-idempotency-", ".db");
    database.toFile().deleteOnExit();
    List<String> all = new ArrayList<>(List.of(
        "server.port=0",
        "server.address=127.0.0.1",
        "spring.main.banner-mode=off",
        "spring.datasource.url=jdbc:sqlite:" + database,
        "spring.flyway.enabled=false",
        "spring.liquibase.enabled=false",
        "logging.level.root=warn"));
    all.addAll(List.of(properties));
    context = new SpringApplicationBuilder(app).properties(all.toArray(String[]::new)).run();
    base = "http://127.0.0.1:" + context.getEnvironment().getProperty("local.server.port");
  }

  ConfigurableApplicationContext context() {
    return context;
  }

  /** A request to send: the path, the key and the body. */
  static final class Send {

    final String path;
    String key;
    String contentType = "application/json";
    byte[] body = "{\"sku\":\"TBL-OAK-180\",\"qty\":1}".getBytes(UTF_8);
    final List<String> headers = new ArrayList<>();

    Send(String path) {
      this.path = path;
    }

    Send key(String value) {
      key = value;
      return this;
    }

    Send body(String type, String value) {
      return body(type, value.getBytes(UTF_8));
    }

    Send body(String type, byte[] value) {
      contentType = type;
      body = value;
      return this;
    }

    Send header(String name, String value) {
      headers.add(name);
      headers.add(value);
      return this;
    }

    Send user(String name) {
      return header("Authorization",
          "Basic " + Base64.getEncoder().encodeToString((name + ":secret").getBytes(UTF_8)));
    }
  }

  static Send post(String path) {
    return new Send(path);
  }

  HttpResponse<String> send(Send send) throws IOException, InterruptedException {
    HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(base + send.path))
        .POST(HttpRequest.BodyPublishers.ofByteArray(send.body))
        .header("Content-Type", send.contentType);
    if (send.key != null) {
      request.header("Idempotency-Key", "\"" + send.key + "\"");
    }
    for (int i = 0; i < send.headers.size(); i += 2) {
      request.header(send.headers.get(i), send.headers.get(i + 1));
    }
    return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
  }

  @Override
  public void close() {
    context.close();
    client.close();
  }
}
