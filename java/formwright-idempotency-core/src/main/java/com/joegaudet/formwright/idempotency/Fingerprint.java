package com.joegaudet.formwright.idempotency;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

/** The fingerprint of a request (FR-3 of the protocol). */
public final class Fingerprint {

  private static final byte[] MULTIPART = "multipart/form-data\n".getBytes(StandardCharsets.UTF_8);
  private static final byte[] LF = {'\n'};

  private Fingerprint() {}

  /**
   * The fingerprint of a request: the hex SHA-256 of the method, the target and the body, with a
   * line feed between each part. For {@code multipart/form-data}, the body is {@code
   * multipart/form-data} LF, then the hex SHA-256 of each part and LF.
   *
   * @param method the request method. It is put in upper case.
   * @param target the request target as received: the path and the query string
   * @param contentType the {@code Content-Type} header, or {@code null}
   * @param body the raw body
   * @return 64 lower-case hex characters
   */
  public static String of(String method, String target, String contentType, byte[] body) {
    MessageDigest digest = Hashing.sha256();
    digest.update((method.toUpperCase(Locale.ROOT) + "\n" + target + "\n").getBytes(StandardCharsets.UTF_8));
    Optional<List<Multipart.Range>> parts = Multipart.boundaryOf(contentType)
        .flatMap(boundary -> Multipart.split(body, boundary));
    if (parts.isPresent()) {
      digest.update(MULTIPART);
      MessageDigest part = Hashing.sha256();
      for (Multipart.Range range : parts.get()) {
        part.update(body, range.start(), range.length());
        digest.update(Hashing.hex(part.digest()).getBytes(StandardCharsets.US_ASCII));
        digest.update(LF);
      }
    } else {
      digest.update(body);
    }
    return Hashing.hex(digest.digest());
  }
}
