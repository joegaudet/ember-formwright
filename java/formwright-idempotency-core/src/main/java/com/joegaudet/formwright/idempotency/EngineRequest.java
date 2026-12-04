package com.joegaudet.formwright.idempotency;

import java.io.IOException;
import java.util.Objects;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;

/**
 * One request, as an adapter gives it to the engine. Make it with {@link #builder()}.
 *
 * @param method the request method
 * @param path the path as received, with no query string
 * @param target the path and the query string as received
 * @param key the value of the {@code Idempotency-Key} header, or {@code null}
 * @param contentType the value of the {@code Content-Type} header, or {@code null}
 * @param contentLength the value of the {@code Content-Length} header, or -1 when the adapter does
 *     not know it
 * @param scope the scope of the request. The engine calls it only for a protected request.
 * @param body the body. The engine calls it only for a protected request, and one time.
 * @param markedRequired whether the adapter marks the route as required, for example with an
 *     annotation. The engine calls it only when it needs to know.
 */
public record EngineRequest(
    String method,
    String path,
    String target,
    String key,
    String contentType,
    long contentLength,
    Supplier<String> scope,
    Body body,
    BooleanSupplier markedRequired) {

  /** Checks the fields. */
  public EngineRequest {
    Objects.requireNonNull(method, "method");
    Objects.requireNonNull(path, "path");
    Objects.requireNonNull(target, "target");
    Objects.requireNonNull(scope, "scope");
    Objects.requireNonNull(body, "body");
    Objects.requireNonNull(markedRequired, "markedRequired");
  }

  /** Reads the body of a request. */
  @FunctionalInterface
  public interface Body {

    /**
     * Reads the body. An adapter reads at most {@code maxBodyBytes + 1} bytes, so that the engine
     * sees a body over the limit with no read of the full body.
     *
     * @return the bytes
     * @throws IOException when the read fails
     */
    byte[] read() throws IOException;
  }

  /**
   * A new builder.
   *
   * @return the builder
   */
  public static Builder builder() {
    return new Builder();
  }

  /** Builds an {@link EngineRequest}. */
  public static final class Builder {

    private String method;
    private String path;
    private String target;
    private String key;
    private String contentType;
    private long contentLength = -1;
    private Supplier<String> scope = () -> Scopes.ANONYMOUS;
    private Body body = () -> new byte[0];
    private BooleanSupplier markedRequired = () -> false;

    private Builder() {}

    /**
     * The request method.
     *
     * @param value the method
     * @return this builder
     */
    public Builder method(String value) {
      this.method = value;
      return this;
    }

    /**
     * The path as received, with no query string.
     *
     * @param value the path
     * @return this builder
     */
    public Builder path(String value) {
      this.path = value;
      return this;
    }

    /**
     * The path and the query string as received.
     *
     * @param value the target
     * @return this builder
     */
    public Builder target(String value) {
      this.target = value;
      return this;
    }

    /**
     * The value of the {@code Idempotency-Key} header.
     *
     * @param value the value, or {@code null}
     * @return this builder
     */
    public Builder key(String value) {
      this.key = value;
      return this;
    }

    /**
     * The value of the {@code Content-Type} header.
     *
     * @param value the value, or {@code null}
     * @return this builder
     */
    public Builder contentType(String value) {
      this.contentType = value;
      return this;
    }

    /**
     * The value of the {@code Content-Length} header.
     *
     * @param value the length, or -1
     * @return this builder
     */
    public Builder contentLength(long value) {
      this.contentLength = value;
      return this;
    }

    /**
     * The scope of the request, for example from {@link Scopes#defaultScope}.
     *
     * @param value gives the scope
     * @return this builder
     */
    public Builder scope(Supplier<String> value) {
      this.scope = value;
      return this;
    }

    /**
     * The body of the request.
     *
     * @param value reads the body
     * @return this builder
     */
    public Builder body(Body value) {
      this.body = value;
      return this;
    }

    /**
     * Whether the adapter marks the route as required.
     *
     * @param value gives {@code true} for a required route
     * @return this builder
     */
    public Builder markedRequired(BooleanSupplier value) {
      this.markedRequired = value;
      return this;
    }

    /**
     * The request.
     *
     * @return the request
     */
    public EngineRequest build() {
      return new EngineRequest(method, path, target, key, contentType, contentLength, scope, body, markedRequired);
    }
  }
}
