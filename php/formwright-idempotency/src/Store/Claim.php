<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Store;

use Formwright\Idempotency\SavedResponse;

/**
 * The result of {@see IdempotencyStore::claim()}.
 *
 * - `claimed`: the caller owns the record and runs the handler. `token` is set.
 * - `in-flight`: another request runs the handler now. `fingerprint` is set.
 * - `completed`: a request finished, and the store has its response. `fingerprint` and
 *   `response` are set.
 */
final class Claim
{
    /**
     * @param  'claimed'|'in-flight'|'completed'  $outcome
     */
    private function __construct(
        public readonly string $outcome,
        public readonly ?string $token = null,
        public readonly ?string $fingerprint = null,
        public readonly ?SavedResponse $response = null,
    ) {
    }

    public static function claimed(string $token): self
    {
        return new self('claimed', token: $token);
    }

    public static function inFlight(string $fingerprint): self
    {
        return new self('in-flight', fingerprint: $fingerprint);
    }

    public static function completed(string $fingerprint, SavedResponse $response): self
    {
        return new self('completed', fingerprint: $fingerprint, response: $response);
    }
}
