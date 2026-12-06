package com.joegaudet.formwright.idempotency.spring;

import jakarta.servlet.http.Part;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import org.springframework.http.ContentDisposition;

/** One part of a cached multipart body. Its content is a range of the body, with no copy. */
final class CachedPart implements Part {

  private final Map<String, List<String>> headers;
  private final byte[] body;
  private final int offset;
  private final int length;
  private final String location;
  private final ContentDisposition disposition;

  CachedPart(Map<String, List<String>> headers, byte[] body, int offset, int length, String location) {
    this.headers = headers;
    this.body = body;
    this.offset = offset;
    this.length = length;
    this.location = location;
    String value = getHeader("Content-Disposition");
    this.disposition = value == null ? ContentDisposition.empty() : ContentDisposition.parse(value);
  }

  @Override
  public InputStream getInputStream() {
    return new ByteArrayInputStream(body, offset, length);
  }

  @Override
  public String getContentType() {
    return getHeader("Content-Type");
  }

  @Override
  public String getName() {
    return disposition.getName();
  }

  @Override
  public String getSubmittedFileName() {
    return disposition.getFilename();
  }

  @Override
  public long getSize() {
    return length;
  }

  @Override
  public void write(String fileName) throws IOException {
    Path path = Path.of(fileName);
    if (!path.isAbsolute()) {
      path = Path.of(location == null || location.isEmpty() ? System.getProperty("java.io.tmpdir") : location)
          .resolve(path);
    }
    try (OutputStream out = Files.newOutputStream(path)) {
      out.write(body, offset, length);
    }
  }

  @Override
  public void delete() {
    // The content is in memory, so there is no file to delete.
  }

  @Override
  public String getHeader(String name) {
    for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
      if (entry.getKey().equalsIgnoreCase(name)) {
        return entry.getValue().getFirst();
      }
    }
    return null;
  }

  @Override
  public Collection<String> getHeaders(String name) {
    for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
      if (entry.getKey().equalsIgnoreCase(name)) {
        return List.copyOf(entry.getValue());
      }
    }
    return List.of();
  }

  @Override
  public Collection<String> getHeaderNames() {
    return List.copyOf(headers.keySet());
  }
}
