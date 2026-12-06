package com.joegaudet.formwright.idempotency.spring;

import com.joegaudet.formwright.idempotency.Multipart;
import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.Part;
import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.SequenceInputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * A request that reads its body one time and gives the same bytes to each reader: the engine, which
 * hashes the raw body, and then the app.
 *
 * <p>A servlet container gives the body one time, and it parses form parameters and multipart
 * parts from that same stream. So this wrapper also parses them, from the cached bytes: {@link
 * #getParameter} for {@code application/x-www-form-urlencoded} and {@code multipart/form-data}, and
 * {@link #getParts()} for {@code multipart/form-data}. It applies the limits of the {@link
 * MultipartConfigElement} of the app, as the container does.
 */
public final class CachedBodyRequest extends HttpServletRequestWrapper {

  /** The request attribute that holds the wrapper, so that a later filter finds it. */
  public static final String ATTRIBUTE = CachedBodyRequest.class.getName();

  private static final String FORM = "application/x-www-form-urlencoded";
  private static final String MULTIPART = "multipart/form-data";
  private static final byte[] HEADERS_END = {'\r', '\n', '\r', '\n'};

  private final long maxBytes;
  private final MultipartConfigElement multipart;
  private byte[] body;
  private InputStream rest;
  private boolean tooLarge;
  private ServletInputStream stream;
  private BufferedReader reader;
  private Map<String, String[]> parameters;
  private List<Part> parts;

  /**
   * Wraps a request.
   *
   * @param request the request
   * @param maxBytes the most bytes to keep: {@code maxBodyBytes}. The engine sees one more byte
   *     for a bigger body, and the app still gets the whole body.
   * @param multipart the multipart limits of the app, or {@code null} for no limits
   */
  public CachedBodyRequest(HttpServletRequest request, long maxBytes, MultipartConfigElement multipart) {
    super(request);
    this.maxBytes = maxBytes;
    this.multipart = multipart;
  }

  /**
   * The body, read one time. For a body over {@code maxBytes}, the first {@code maxBytes + 1}
   * bytes.
   *
   * @return the bytes
   * @throws IOException when the read fails
   */
  public synchronized byte[] cachedBody() throws IOException {
    if (body == null) {
      InputStream in = super.getInputStream();
      int limit = (int) Math.min(Integer.MAX_VALUE - 8, maxBytes + 1);
      long declared = getContentLengthLong();
      if (declared >= 0 && declared < limit) {
        // One array of the declared length: no copy of the body.
        byte[] exact = new byte[(int) declared];
        int read = in.readNBytes(exact, 0, exact.length);
        body = read == exact.length ? exact : Arrays.copyOf(exact, read);
      } else {
        body = in.readNBytes(limit);
      }
      tooLarge = body.length == limit;
      rest = tooLarge ? in : InputStream.nullInputStream();
    }
    return body;
  }

  @Override
  public synchronized ServletInputStream getInputStream() throws IOException {
    if (stream == null) {
      cachedBody();
      stream = new CachedInputStream(new SequenceInputStream(new ByteArrayInputStream(body), rest));
    }
    return stream;
  }

  @Override
  public synchronized BufferedReader getReader() throws IOException {
    if (reader == null) {
      reader = new BufferedReader(new InputStreamReader(getInputStream(), charset(StandardCharsets.ISO_8859_1)));
    }
    return reader;
  }

  @Override
  public String getParameter(String name) {
    String[] values = parameters().get(name);
    return values == null || values.length == 0 ? null : values[0];
  }

  @Override
  public Map<String, String[]> getParameterMap() {
    return parameters();
  }

  @Override
  public Enumeration<String> getParameterNames() {
    return Collections.enumeration(parameters().keySet());
  }

  @Override
  public String[] getParameterValues(String name) {
    String[] values = parameters().get(name);
    return values == null ? null : values.clone();
  }

  @Override
  public Collection<Part> getParts() throws IOException, jakarta.servlet.ServletException {
    if (!isType(MULTIPART)) {
      return super.getParts();
    }
    return parts();
  }

  @Override
  public Part getPart(String name) throws IOException, jakarta.servlet.ServletException {
    if (!isType(MULTIPART)) {
      return super.getPart(name);
    }
    for (Part part : parts()) {
      if (name.equals(part.getName())) {
        return part;
      }
    }
    return null;
  }

  private boolean isType(String mediaType) {
    String contentType = getContentType();
    return contentType != null && contentType.toLowerCase(Locale.ROOT).startsWith(mediaType);
  }

  private Charset charset(Charset fallback) {
    String encoding = getCharacterEncoding();
    return encoding == null ? fallback : Charset.forName(encoding);
  }

  private synchronized byte[] wholeBody() throws IOException {
    cachedBody();
    if (tooLarge && stream == null) {
      byte[] more = rest.readAllBytes();
      byte[] all = new byte[body.length + more.length];
      System.arraycopy(body, 0, all, 0, body.length);
      System.arraycopy(more, 0, all, body.length, more.length);
      body = all;
      rest = InputStream.nullInputStream();
      tooLarge = false;
    }
    return body;
  }

  private synchronized Map<String, String[]> parameters() {
    if (parameters != null) {
      return parameters;
    }
    if (!isType(FORM) && !isType(MULTIPART)) {
      parameters = super.getParameterMap();
      return parameters;
    }
    Map<String, List<String>> values = new LinkedHashMap<>();
    String query = getQueryString();
    if (query != null) {
      parseForm(query.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8, values);
    }
    try {
      if (isType(FORM)) {
        parseForm(wholeBody(), charset(StandardCharsets.UTF_8), values);
      } else {
        for (Part part : parts()) {
          if (part.getSubmittedFileName() == null) {
            values.computeIfAbsent(part.getName(), name -> new ArrayList<>())
                .add(new String(part.getInputStream().readAllBytes(), partCharset(part)));
          }
        }
      }
    } catch (IOException | IllegalStateException e) {
      // As the container does, a body that does not parse gives no parameters.
    }
    Map<String, String[]> result = new LinkedHashMap<>();
    values.forEach((name, list) -> result.put(name, list.toArray(String[]::new)));
    parameters = Collections.unmodifiableMap(result);
    return parameters;
  }

  private Charset partCharset(Part part) {
    String contentType = part.getContentType();
    if (contentType != null) {
      for (String parameter : contentType.split(";")) {
        String[] pair = parameter.trim().split("=", 2);
        if (pair.length == 2 && pair[0].trim().equalsIgnoreCase("charset")) {
          return Charset.forName(pair[1].trim().replace("\"", ""));
        }
      }
    }
    return charset(StandardCharsets.UTF_8);
  }

  private static void parseForm(byte[] text, Charset charset, Map<String, List<String>> values) {
    int start = 0;
    while (start <= text.length) {
      int end = start;
      while (end < text.length && text[end] != '&') {
        end++;
      }
      if (end > start) {
        int equals = start;
        while (equals < end && text[equals] != '=') {
          equals++;
        }
        String name = decode(text, start, equals, charset);
        String value = equals < end ? decode(text, equals + 1, end, charset) : "";
        values.computeIfAbsent(name, key -> new ArrayList<>()).add(value);
      }
      start = end + 1;
    }
  }

  private static String decode(byte[] text, int from, int to, Charset charset) {
    byte[] out = new byte[to - from];
    int length = 0;
    for (int i = from; i < to; i++) {
      byte b = text[i];
      if (b == '+') {
        out[length++] = ' ';
      } else if (b == '%' && i + 2 < to && hex(text[i + 1]) >= 0 && hex(text[i + 2]) >= 0) {
        out[length++] = (byte) (hex(text[i + 1]) * 16 + hex(text[i + 2]));
        i += 2;
      } else {
        out[length++] = b;
      }
    }
    return new String(out, 0, length, charset);
  }

  private static int hex(byte b) {
    return Character.digit(b, 16);
  }

  private synchronized List<Part> parts() throws IOException {
    if (parts != null) {
      return parts;
    }
    byte[] all = wholeBody();
    if (multipart != null && multipart.getMaxRequestSize() > 0 && all.length > multipart.getMaxRequestSize()) {
      throw new IllegalStateException("The request of " + all.length + " bytes exceeds its maximum permitted size of "
          + multipart.getMaxRequestSize() + " bytes.");
    }
    Optional<List<Multipart.Range>> ranges = Multipart.boundaryOf(getContentType())
        .flatMap(boundary -> Multipart.split(all, boundary));
    if (ranges.isEmpty()) {
      throw new IllegalStateException("The multipart body has no parts that the middleware can read.");
    }
    List<Part> result = new ArrayList<>();
    for (Multipart.Range range : ranges.get()) {
      String headerText;
      int contentStart;
      if (range.length() >= 2 && all[range.start()] == '\r' && all[range.start() + 1] == '\n') {
        headerText = "";
        contentStart = range.start() + 2;
      } else {
        int split = Multipart.indexOf(all, HEADERS_END, range.start());
        if (split < 0 || split + HEADERS_END.length > range.end()) {
          throw new IllegalStateException("A part of the multipart body has no end of its headers.");
        }
        headerText = new String(all, range.start(), split - range.start(), StandardCharsets.UTF_8);
        contentStart = split + HEADERS_END.length;
      }
      CachedPart part = new CachedPart(parseHeaders(headerText), all, contentStart, range.end() - contentStart,
          multipart == null ? "" : multipart.getLocation());
      if (multipart != null && multipart.getMaxFileSize() > 0 && part.getSize() > multipart.getMaxFileSize()) {
        throw new IllegalStateException("The field " + part.getName() + " exceeds its maximum permitted size of "
            + multipart.getMaxFileSize() + " bytes.");
      }
      result.add(part);
    }
    parts = Collections.unmodifiableList(result);
    return parts;
  }

  private static Map<String, List<String>> parseHeaders(String text) {
    Map<String, List<String>> headers = new LinkedHashMap<>();
    for (String line : text.split("\r\n")) {
      int colon = line.indexOf(':');
      if (colon > 0) {
        headers.computeIfAbsent(line.substring(0, colon).trim(), name -> new ArrayList<>())
            .add(line.substring(colon + 1).trim());
      }
    }
    return headers;
  }

  /** An input stream of the cached bytes. */
  private static final class CachedInputStream extends ServletInputStream {

    private final InputStream in;
    private boolean finished;

    CachedInputStream(InputStream in) {
      this.in = in;
    }

    @Override
    public int read() throws IOException {
      int b = in.read();
      finished = b < 0;
      return b;
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
      int count = in.read(buffer, offset, length);
      finished = count < 0;
      return count;
    }

    @Override
    public boolean isFinished() {
      return finished;
    }

    @Override
    public boolean isReady() {
      return true;
    }

    @Override
    public void setReadListener(ReadListener listener) {
      throw new UnsupportedOperationException("The middleware read the body, so non-blocking reads are not available");
    }
  }
}
