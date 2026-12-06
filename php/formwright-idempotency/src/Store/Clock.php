<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Store;

/**
 * @internal The clocks and the tokens of the stores.
 */
final class Clock
{
    private function __construct()
    {
    }

    /** Unix time in milliseconds. */
    public static function now(): int
    {
        return (int) floor(microtime(true) * 1000);
    }

    /** A new random token for a claim: 32 hex characters. */
    public static function token(): string
    {
        return bin2hex(random_bytes(16));
    }
}
