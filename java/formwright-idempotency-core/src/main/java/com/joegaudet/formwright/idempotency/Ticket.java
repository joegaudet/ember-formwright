package com.joegaudet.formwright.idempotency;

/**
 * A claimed request. Give it to {@link IdempotencyEngine#finish} or {@link IdempotencyEngine#abort}.
 *
 * @param storeKey the hashed key of the record
 * @param token the token of the claim
 * @param method the request method
 * @param path the request path
 * @param startedNanos when the engine got the request, from {@link System#nanoTime()}
 */
public record Ticket(String storeKey, String token, String method, String path, long startedNanos) {}
