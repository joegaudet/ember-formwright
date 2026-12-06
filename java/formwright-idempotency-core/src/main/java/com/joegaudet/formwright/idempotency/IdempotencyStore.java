package com.joegaudet.formwright.idempotency;

import java.time.Duration;

/**
 * The place that keeps the records (FR-8 of the protocol). {@code claim} is atomic. {@code
 * complete} and {@code release} act only on a record in flight with the token of the caller, so a
 * request whose lock expired cannot overwrite a newer one. A record is live until its expiry time,
 * and that time included. An implementation is safe for use by many threads.
 */
public interface IdempotencyStore {

  /**
   * Claims the record of a store key. With no live record, it writes an in-flight record that
   * expires after {@code lockTimeout}, and returns its new random token. Else it returns the state
   * and the fingerprint of the record, and the response of a completed record.
   *
   * @param storeKey the hashed key of the record
   * @param fingerprint the fingerprint of the request
   * @param lockTimeout the time until the in-flight record expires
   * @return the claim
   */
  Claim claim(String storeKey, String fingerprint, Duration lockTimeout);

  /**
   * Saves the response of a claimed record. The record then expires after {@code ttl}.
   *
   * @param storeKey the hashed key of the record
   * @param token the token of the claim
   * @param response the response to replay
   * @param ttl the time until the record expires
   */
  void complete(String storeKey, String token, SavedResponse response, Duration ttl);

  /**
   * Deletes a claimed record, so that the next request runs the handler.
   *
   * @param storeKey the hashed key of the record
   * @param token the token of the claim
   */
  void release(String storeKey, String token);
}
