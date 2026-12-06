package com.joegaudet.formwright.idempotency.spring;

import static java.nio.charset.StandardCharsets.UTF_8;
import static org.assertj.core.api.Assertions.assertThat;

import com.joegaudet.formwright.idempotency.Header;
import com.joegaudet.formwright.idempotency.SavedResponse;
import java.io.PrintWriter;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletResponse;

class CapturingResponseTest {

  private final MockHttpServletResponse raw = new MockHttpServletResponse();

  @Test
  void aSmallBodyStaysInTheBufferUntilTheCopy() throws Exception {
    CapturingResponse response = new CapturingResponse(raw, 100);
    response.setStatus(201);
    response.getOutputStream().write("{\"id\":41}".getBytes(UTF_8));
    response.getOutputStream().flush();
    response.flushBuffer();
    assertThat(raw.isCommitted()).isFalse();
    assertThat(raw.getContentAsByteArray()).isEmpty();
    assertThat(response.body()).asString(UTF_8).isEqualTo("{\"id\":41}");
    assertThat(response.total()).isEqualTo(9);
    assertThat(response.overLimit()).isFalse();
    response.copyToResponse();
    assertThat(raw.getContentAsString()).isEqualTo("{\"id\":41}");
  }

  @Test
  void theWriterUsesTheCharacterEncoding() throws Exception {
    CapturingResponse response = new CapturingResponse(raw, 100);
    response.setCharacterEncoding("UTF-8");
    PrintWriter writer = response.getWriter();
    writer.print("café");
    writer.flush();
    assertThat(response.body()).asString(UTF_8).isEqualTo("café");
    response.copyToResponse();
    assertThat(raw.getContentAsByteArray()).asString(UTF_8).isEqualTo("café");
  }

  @Test
  void aBodyOverTheLimitGoesToTheClientAndIsNotKept() throws Exception {
    CapturingResponse response = new CapturingResponse(raw, 10);
    response.getOutputStream().write("0123456789".getBytes(UTF_8));
    assertThat(response.overLimit()).isFalse();
    response.getOutputStream().write("abc".getBytes(UTF_8));
    response.getOutputStream().write('d');
    assertThat(response.overLimit()).isTrue();
    assertThat(response.total()).isEqualTo(14);
    assertThat(raw.getContentAsString()).isEqualTo("0123456789abcd");
    response.copyToResponse();
    assertThat(raw.getContentAsString()).isEqualTo("0123456789abcd");
  }

  @Test
  void theHookGetsTheRecordBeforeTheFirstByteOverTheLimitGoesToTheClient() throws Exception {
    List<Integer> sentBefore = new ArrayList<>();
    List<SavedResponse> records = new ArrayList<>();
    CapturingResponse response = new CapturingResponse(raw, 10, record -> {
      sentBefore.add(raw.getContentAsByteArray().length);
      records.add(record);
    });
    response.setStatus(201);
    response.setHeader("Location", "/orders/7");
    response.getOutputStream().write("0123456789".getBytes(UTF_8));
    assertThat(records).isEmpty();
    response.getOutputStream().write("abc".getBytes(UTF_8));
    response.getOutputStream().write('d');
    assertThat(sentBefore).containsExactly(0);
    assertThat(records).singleElement().satisfies(record -> {
      assertThat(record.status()).isEqualTo(201);
      assertThat(record.headers()).contains(new Header("Location", "/orders/7"));
      assertThat(record.body()).isEmpty();
    });
    assertThat(raw.getContentAsString()).isEqualTo("0123456789abcd");
  }

  @Test
  void theHookOfAWriterOverTheLimitSendsEachByteOneTime() throws Exception {
    List<Integer> sentBefore = new ArrayList<>();
    CapturingResponse response =
        new CapturingResponse(raw, 10, record -> sentBefore.add(raw.getContentAsByteArray().length));
    PrintWriter writer = response.getWriter();
    writer.print("0123456789abcd");
    writer.flush();
    writer.print("efg");
    writer.flush();
    assertThat(sentBefore).containsExactly(0);
    assertThat(raw.getContentAsString()).isEqualTo("0123456789abcdefg");
  }

  @Test
  void sendErrorIsMarkedAndClearsTheBuffer() throws Exception {
    CapturingResponse response = new CapturingResponse(raw, 100);
    response.getOutputStream().write("partial".getBytes(UTF_8));
    response.sendError(404, "Not Found");
    assertThat(response.errorSent()).isTrue();
    assertThat(response.body()).isEmpty();
    assertThat(raw.getStatus()).isEqualTo(404);
  }

  @Test
  void resetClearsTheBuffer() throws Exception {
    CapturingResponse response = new CapturingResponse(raw, 100);
    response.getOutputStream().write("first".getBytes(UTF_8));
    response.resetBuffer();
    response.getOutputStream().write("second".getBytes(UTF_8));
    assertThat(response.body()).asString(UTF_8).isEqualTo("second");
    response.reset();
    assertThat(response.body()).isEmpty();
  }

  @Test
  void theHeadersHaveEachValueAndTheContentTypeOnce() {
    CapturingResponse response = new CapturingResponse(raw, 100);
    response.setContentType("application/json");
    response.addHeader("Link", "</a>; rel=\"next\"");
    response.addHeader("Link", "</b>; rel=\"last\"");
    response.setHeader("Location", "/orders/41");
    assertThat(response.headers()).contains(
        new Header("Link", "</a>; rel=\"next\""),
        new Header("Link", "</b>; rel=\"last\""),
        new Header("Location", "/orders/41"));
    assertThat(response.headers()).filteredOn(header -> header.name().equalsIgnoreCase("content-type"))
        .extracting(Header::value).containsExactly("application/json");
  }
}
