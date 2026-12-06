<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * A claimed request. Give it to {@see IdempotencyEngine::finish()} or
 * {@see IdempotencyEngine::abort()}.
 */
final class Ticket
{
    /**
     * @param  string  $storeKey  The hashed key of the record.
     * @param  string  $token  The token of the claim.
     * @param  string  $method  The request method.
     * @param  string  $path  The request path.
     * @param  int  $started  When the engine got the request, from `hrtime(true)`.
     */
    public function __construct(
        public readonly string $storeKey,
        public readonly string $token,
        public readonly string $method,
        public readonly string $path,
        public readonly int $started,
    ) {
    }
}
