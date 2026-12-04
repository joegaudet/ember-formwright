<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Store;

use Formwright\Idempotency\SavedResponse;

/**
 * The place that keeps the records (FR-8 of the protocol). `claim` is atomic. `complete` and
 * `release` act only when the record is in flight and the token of the caller matches, so a
 * request whose lock expired cannot overwrite a newer one. A record is live until its expiry
 * time, and that time included. Each time is in milliseconds.
 */
interface IdempotencyStore
{
    /**
     * Claims the record of a store key. When there is no live record, it writes an in-flight
     * record that expires after `$lockTimeout`, and returns its token.
     *
     * @param  string  $storeKey  The hashed key of the record.
     * @param  string  $fingerprint  The fingerprint of the request.
     * @param  int  $lockTimeout  The time until the in-flight record expires.
     */
    public function claim(string $storeKey, string $fingerprint, int $lockTimeout): Claim;

    /**
     * Saves the response of a claimed record. The record expires after `$ttl`.
     *
     * @param  string  $storeKey  The hashed key of the record.
     * @param  string  $token  The token of the claim.
     * @param  SavedResponse  $response  The response to replay.
     * @param  int  $ttl  The time until the record expires.
     */
    public function complete(string $storeKey, string $token, SavedResponse $response, int $ttl): void;

    /**
     * Deletes a claimed record, so that the next request runs the handler.
     *
     * @param  string  $storeKey  The hashed key of the record.
     * @param  string  $token  The token of the claim.
     */
    public function release(string $storeKey, string $token): void;
}
