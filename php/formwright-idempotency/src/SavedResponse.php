<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * A response as the store keeps it and as the middleware replays it.
 */
final class SavedResponse
{
    /**
     * @param  int  $status  The HTTP status.
     * @param  list<array{0: string, 1: string}>  $headers  The kept headers: lower-case names, in
     *                                                      the order of the response.
     * @param  string  $body  The body. It is empty when the response was over maxResponseBytes.
     */
    public function __construct(
        public readonly int $status,
        public readonly array $headers,
        public readonly string $body,
    ) {
    }
}
