package com.joegaudet.formwright.idempotency;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** The hex SHA-256 of text (as UTF-8) or of bytes. */
public final class Hashing {

  private static final HexFormat HEX = HexFormat.of();

  private Hashing() {}

  /**
   * A new SHA-256 digest. Each Java platform has SHA-256.
   *
   * @return the digest
   */
  public static MessageDigest sha256() {
    try {
      return MessageDigest.getInstance("SHA-256");
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("The Java platform has no SHA-256", e);
    }
  }

  /**
   * The hex SHA-256 of text, as UTF-8.
   *
   * @param text the text
   * @return 64 lower-case hex characters
   */
  public static String sha256Hex(String text) {
    return sha256Hex(text.getBytes(StandardCharsets.UTF_8));
  }

  /**
   * The hex SHA-256 of bytes.
   *
   * @param bytes the bytes
   * @return 64 lower-case hex characters
   */
  public static String sha256Hex(byte[] bytes) {
    return sha256Hex(bytes, 0, bytes.length);
  }

  /**
   * The hex SHA-256 of a range of bytes.
   *
   * @param bytes the bytes
   * @param offset the first byte
   * @param length the number of bytes
   * @return 64 lower-case hex characters
   */
  public static String sha256Hex(byte[] bytes, int offset, int length) {
    MessageDigest digest = sha256();
    digest.update(bytes, offset, length);
    return hex(digest.digest());
  }

  /**
   * Lower-case hex.
   *
   * @param bytes the bytes
   * @return two hex characters for each byte
   */
  public static String hex(byte[] bytes) {
    return HEX.formatHex(bytes);
  }
}
