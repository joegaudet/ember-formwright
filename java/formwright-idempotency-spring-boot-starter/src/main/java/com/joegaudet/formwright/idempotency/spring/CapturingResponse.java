package com.joegaudet.formwright.idempotency.spring;

import com.joegaudet.formwright.idempotency.Header;
import com.joegaudet.formwright.idempotency.SavedResponse;
import jakarta.servlet.ServletOutputStream;
import jakarta.servlet.WriteListener;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpServletResponseWrapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;

/**
 * A response that keeps the body of the handler in a buffer, so that the middleware saves the
 * record before the client gets the response. A retry that comes after the response then gets the
 * replay, not a 409.
 *
 * <p>A body over the limit ({@code maxResponseBytes}) is not saved. The wrapper gives the record
 * of the status and the headers to the hook first, then sends the buffer and each next byte to the
 * client at once. So the record is saved before the client can get the end of the response. The
 * status and the headers go to the wrapped response; the middleware reads them from it.
 */
final class CapturingResponse extends HttpServletResponseWrapper {

  private final long limit;
  private final Consumer<SavedResponse> beforeSend;
  private final ByteArrayOutputStream buffer = new ByteArrayOutputStream();
  private final CapturingStream stream = new CapturingStream();
  private PrintWriter writer;
  private boolean overLimit;
  private boolean errorSent;
  private long total;

  CapturingResponse(HttpServletResponse response, long limit) {
    this(response, limit, record -> {});
  }

  /**
   * @param beforeSend gets the record of a body over the limit: the status, the headers and no
   *     body. It runs one time, before the first byte goes to the client.
   */
  CapturingResponse(HttpServletResponse response, long limit, Consumer<SavedResponse> beforeSend) {
    super(response);
    this.limit = limit;
    this.beforeSend = beforeSend;
  }

  /** The bytes in the buffer: the whole body, when it is not over the limit. */
  byte[] body() {
    flushWriter();
    return buffer.toByteArray();
  }

  /** The number of bytes that the handler wrote. */
  long total() {
    flushWriter();
    return total;
  }

  /** {@code true} when the body went over the limit and went to the client. */
  boolean overLimit() {
    flushWriter();
    return overLimit;
  }

  /** {@code true} after {@link #sendError}: the container then writes an error page. */
  boolean errorSent() {
    return errorSent;
  }

  /** The headers of the response, each value, and the content type once. */
  List<Header> headers() {
    List<Header> headers = new ArrayList<>();
    boolean contentType = false;
    for (String name : getHeaderNames()) {
      contentType |= name.equalsIgnoreCase("Content-Type");
      for (String value : getHeaders(name)) {
        headers.add(new Header(name, value));
      }
    }
    if (!contentType && getContentType() != null) {
      headers.add(new Header("Content-Type", getContentType()));
    }
    return headers;
  }

  /** Sends the buffer to the client. */
  void copyToResponse() throws IOException {
    flushWriter();
    if (!overLimit && buffer.size() > 0) {
      ServletOutputStream out = getResponse().getOutputStream();
      buffer.writeTo(out);
      buffer.reset();
    }
  }

  @Override
  public ServletOutputStream getOutputStream() {
    return stream;
  }

  @Override
  public PrintWriter getWriter() {
    if (writer == null) {
      String encoding = getCharacterEncoding();
      writer = new PrintWriter(new OutputStreamWriter(stream,
          encoding == null ? StandardCharsets.ISO_8859_1 : Charset.forName(encoding)));
    }
    return writer;
  }

  @Override
  public void flushBuffer() throws IOException {
    flushWriter();
    if (overLimit) {
      super.flushBuffer();
    }
  }

  @Override
  public void resetBuffer() {
    flushWriter();
    buffer.reset();
    if (!overLimit) {
      total = 0;
    }
    super.resetBuffer();
  }

  @Override
  public void reset() {
    flushWriter();
    buffer.reset();
    if (!overLimit) {
      total = 0;
    }
    super.reset();
  }

  @Override
  public void sendError(int status) throws IOException {
    markError();
    super.sendError(status);
  }

  @Override
  public void sendError(int status, String message) throws IOException {
    markError();
    super.sendError(status, message);
  }

  private void markError() {
    errorSent = true;
    flushWriter();
    buffer.reset();
  }

  private void flushWriter() {
    if (writer != null) {
      writer.flush();
    }
  }

  /** Keeps the bytes until they go over the limit, then sends them on. */
  private final class CapturingStream extends ServletOutputStream {

    @Override
    public void write(int b) throws IOException {
      write(new byte[] {(byte) b}, 0, 1);
    }

    @Override
    public void write(byte[] bytes, int offset, int length) throws IOException {
      total += length;
      if (overLimit) {
        getResponse().getOutputStream().write(bytes, offset, length);
        return;
      }
      if (buffer.size() + (long) length <= limit) {
        buffer.write(bytes, offset, length);
        return;
      }
      beforeSend.accept(new SavedResponse(getStatus(), headers(), new byte[0]));
      overLimit = true;
      ServletOutputStream out = getResponse().getOutputStream();
      buffer.writeTo(out);
      buffer.reset();
      out.write(bytes, offset, length);
    }

    @Override
    public void flush() throws IOException {
      if (overLimit) {
        getResponse().getOutputStream().flush();
      }
    }

    @Override
    public boolean isReady() {
      return true;
    }

    @Override
    public void setWriteListener(WriteListener listener) {
      throw new UnsupportedOperationException("The middleware keeps the body, so non-blocking writes are not available");
    }
  }
}
