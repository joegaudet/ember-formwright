<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * The result of {@see IdempotencyEngine::begin()}.
 *
 * - `pass`: run the handler with no protection.
 * - `respond`: write `response`, and do not run the handler: a replay or a problem.
 * - `proceed`: run the handler, then call `finish` with its response, or `abort` on an exception.
 */
final class Begin
{
    /**
     * @param  'pass'|'respond'|'proceed'  $action
     */
    private function __construct(
        public readonly string $action,
        public readonly ?SavedResponse $response = null,
        public readonly ?Ticket $ticket = null,
    ) {
    }

    public static function pass(): self
    {
        return new self('pass');
    }

    public static function respond(SavedResponse $response): self
    {
        return new self('respond', response: $response);
    }

    public static function proceed(Ticket $ticket): self
    {
        return new self('proceed', ticket: $ticket);
    }
}
