<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * What the middleware did with one request (FR-9 of the protocol). `onEvent` gets it.
 */
final class IdempotencyEvent
{
    /** Each event type. */
    public const TYPES = [
        'claimed',
        'saved',
        'released',
        'replayed',
        'in-progress',
        'key-reused',
        'missing-key',
        'invalid-key',
        'too-large',
        'anonymous-scope',
    ];

    /**
     * @param  string  $type  What happened: one of {@see TYPES}.
     * @param  string  $method  The request method, in upper case.
     * @param  string  $path  The request path.
     * @param  string|null  $storeKey  The hashed store key, when the request had a valid key and a
     *                                 body under the limit.
     * @param  float  $duration  The time from the start of the request in the middleware, in
     *                           milliseconds.
     */
    public function __construct(
        public readonly string $type,
        public readonly string $method,
        public readonly string $path,
        public readonly ?string $storeKey,
        public readonly float $duration,
    ) {
    }

    /**
     * The event as a log context.
     *
     * @return array{type: string, method: string, path: string, storeKey: ?string, duration: float}
     */
    public function toArray(): array
    {
        return [
            'type' => $this->type,
            'method' => $this->method,
            'path' => $this->path,
            'storeKey' => $this->storeKey,
            'duration' => $this->duration,
        ];
    }
}
