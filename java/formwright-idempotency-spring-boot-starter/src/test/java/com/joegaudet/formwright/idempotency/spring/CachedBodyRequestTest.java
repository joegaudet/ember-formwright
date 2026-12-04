package com.joegaudet.formwright.idempotency.spring;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.http.Part;
import java.io.BufferedReader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;

class CachedBodyRequestTest {

  private static final String BOUNDARY = "----FormBoundaryA1b2C3d4";

  @TempDir
  Path folder;

  private static MockHttpServletRequest post(String contentType, byte[] body) {
    MockHttpServletRequest request = new MockHttpServletRequest("POST", "/orders");
    request.setContentType(contentType);
    request.setContent(body);
    request.setCharacterEncoding("UTF-8");
    return request;
  }

  private static byte[] multipart() {
    return String.join("\r\n",
        "--" + BOUNDARY,
        "Content-Disposition: form-data; name=\"sku\"",
        "",
        "TBL-OAK-180",
        "--" + BOUNDARY,
        "Content-Disposition: form-data; name=\"qty\"",
        "",
        "1",
        "--" + BOUNDARY,
        "Content-Disposition: form-data; name=\"note\"; filename=\"note.txt\"",
        "Content-Type: text/plain",
        "",
        "Deliver after 5 pm.",
        "--" + BOUNDARY + "--",
        "").getBytes(UTF_8);
  }

  @Test
  void theHandlerReadsTheBodyThatTheEngineRead() throws Exception {
    CachedBodyRequest request = new CachedBodyRequest(post("application/json", "{\"qty\":1}".getBytes(UTF_8)), 100, null);
    assertThat(request.cachedBody()).asString(UTF_8).isEqualTo("{\"qty\":1}");
    assertThat(request.getInputStream().readAllBytes()).asString(UTF_8).isEqualTo("{\"qty\":1}");
    assertThat(request.getContentLengthLong()).isEqualTo(9);
  }

  @Test
  void theReaderUsesTheCharacterEncoding() throws Exception {
    CachedBodyRequest request = new CachedBodyRequest(post("text/plain", "café".getBytes(UTF_8)), 100, null);
    request.cachedBody();
    try (BufferedReader reader = request.getReader()) {
      assertThat(reader.readLine()).isEqualTo("café");
    }
  }

  @Test
  void aBodyOverTheLimitStopsTheCacheButTheHandlerGetsAllOfIt() throws Exception {
    byte[] body = "x".repeat(50).getBytes(UTF_8);
    CachedBodyRequest request = new CachedBodyRequest(post("text/plain", body), 10, null);
    assertThat(request.cachedBody()).hasSize(11);
    assertThat(request.getInputStream().readAllBytes()).isEqualTo(body);
  }

  @Test
  void aFormGivesTheParametersOfTheQueryAndTheBody() throws Exception {
    MockHttpServletRequest raw = post("application/x-www-form-urlencoded",
        "sku=TBL-OAK-180&qty=1&qty=2&note=caf%C3%A9+noir&empty=&flag".getBytes(UTF_8));
    raw.setQueryString("qty=0&source=web");
    CachedBodyRequest request = new CachedBodyRequest(raw, 1000, null);
    request.cachedBody();
    assertThat(request.getParameter("sku")).isEqualTo("TBL-OAK-180");
    assertThat(request.getParameterValues("qty")).containsExactly("0", "1", "2");
    assertThat(request.getParameter("note")).isEqualTo("café noir");
    assertThat(request.getParameter("empty")).isEmpty();
    assertThat(request.getParameter("flag")).isEmpty();
    assertThat(request.getParameter("source")).isEqualTo("web");
    assertThat(request.getParameter("none")).isNull();
    assertThat(Collections.list(request.getParameterNames()))
        .containsExactly("qty", "source", "sku", "note", "empty", "flag");
    assertThat(request.getParameterMap()).containsKeys("sku", "qty");
    assertThat(request.getInputStream().readAllBytes()).asString(UTF_8).startsWith("sku=TBL-OAK-180");
  }

  @Test
  void aMultipartBodyGivesItsPartsAndItsTextFields() throws Exception {
    MockHttpServletRequest raw = post("multipart/form-data; boundary=" + BOUNDARY, multipart());
    raw.setQueryString("source=web");
    CachedBodyRequest request = new CachedBodyRequest(raw, 10_000, null);
    request.cachedBody();
    List<Part> parts = List.copyOf(request.getParts());
    assertThat(parts).extracting(Part::getName).containsExactly("sku", "qty", "note");
    Part note = request.getPart("note");
    assertThat(note.getSubmittedFileName()).isEqualTo("note.txt");
    assertThat(note.getContentType()).isEqualTo("text/plain");
    assertThat(note.getSize()).isEqualTo(19);
    assertThat(note.getInputStream().readAllBytes()).asString(UTF_8).isEqualTo("Deliver after 5 pm.");
    assertThat(note.getHeader("content-disposition")).contains("note.txt");
    assertThat(note.getHeaderNames()).containsExactly("Content-Disposition", "Content-Type");
    assertThat(request.getPart("sku").getSubmittedFileName()).isNull();
    assertThat(request.getPart("missing")).isNull();
    assertThat(request.getParameter("sku")).isEqualTo("TBL-OAK-180");
    assertThat(request.getParameter("qty")).isEqualTo("1");
    assertThat(request.getParameter("source")).isEqualTo("web");
    assertThat(request.getParameter("note")).isNull();
    assertThat(request.getInputStream().readAllBytes()).isEqualTo(multipart());
  }

  @Test
  void aPartWritesItsContentToAFile() throws Exception {
    CachedBodyRequest request = new CachedBodyRequest(post("multipart/form-data; boundary=" + BOUNDARY, multipart()),
        10_000, new MultipartConfigElement(folder.toString()));
    request.cachedBody();
    Path absolute = folder.resolve("absolute.txt");
    request.getPart("note").write(absolute.toString());
    request.getPart("note").write("relative.txt");
    assertThat(Files.readString(absolute)).isEqualTo("Deliver after 5 pm.");
    assertThat(Files.readString(folder.resolve("relative.txt"))).isEqualTo("Deliver after 5 pm.");
  }

  @Test
  void aPartOverTheMaximumFileSizeFailsAsTheContainerFails() throws Exception {
    CachedBodyRequest request = new CachedBodyRequest(post("multipart/form-data; boundary=" + BOUNDARY, multipart()),
        10_000, new MultipartConfigElement("", 10, -1, 0));
    request.cachedBody();
    assertThatThrownBy(request::getParts).isInstanceOf(IllegalStateException.class).hasMessageContaining("exceeds");
  }

  @Test
  void aBodyOverTheMaximumRequestSizeFailsAsTheContainerFails() throws Exception {
    CachedBodyRequest request = new CachedBodyRequest(post("multipart/form-data; boundary=" + BOUNDARY, multipart()),
        10_000, new MultipartConfigElement("", -1, 100, 0));
    request.cachedBody();
    assertThatThrownBy(request::getParts).isInstanceOf(IllegalStateException.class).hasMessageContaining("exceeds");
  }

  @Test
  void aBrokenMultipartBodyHasNoParts() throws Exception {
    CachedBodyRequest request = new CachedBodyRequest(post("multipart/form-data; boundary=" + BOUNDARY,
        "no parts here".getBytes(UTF_8)), 10_000, null);
    request.cachedBody();
    assertThatThrownBy(request::getParts).isInstanceOf(IllegalStateException.class);
  }

  @Test
  void anotherContentTypeKeepsTheParametersOfTheContainer() throws Exception {
    MockHttpServletRequest raw = post("application/json", "{}".getBytes(UTF_8));
    raw.addParameter("page", "2");
    CachedBodyRequest request = new CachedBodyRequest(raw, 100, null);
    request.cachedBody();
    assertThat(request.getParameter("page")).isEqualTo("2");
  }
}
