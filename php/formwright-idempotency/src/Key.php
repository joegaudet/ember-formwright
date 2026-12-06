<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * The parse of the `Idempotency-Key` header (FR-1 of the protocol).
 */
final class Key
{
    /** The name of the request header. */
    public const HEADER = 'Idempotency-Key';

    /**
     * The published format of a key: 16 to 255 characters from `A-Z`, `a-z`, `0-9`, `.`, `_`,
     * `:` and `-`. A UUID matches it. `D` stops `$` from matching before a final line feed.
     */
    public const KEY_PATTERN = '/^[A-Za-z0-9._:-]{16,255}$/D';

    private const QUOTED = '/^"([^"\\\\]*)"$/D';

    private function __construct()
    {
    }

    /**
     * Reads the value of the `Idempotency-Key` header. The value is a Structured Field string
     * (`"8e03978e-…"`) or, as Stripe clients send it, a bare token. The vectors in
     * `protocol/vectors/keys.json` define each case.
     *
     * @param  string|null  $header  The field value after the framework joins repeated lines, or
     *                               null when the request has no such header.
     */
    public static function parseKey(?string $header): KeyResult
    {
        if ($header === null) {
            return KeyResult::missing();
        }
        $value = trim($header, " \t");
        if ($value === '') {
            return KeyResult::missing();
        }
        $candidate = preg_match(self::QUOTED, $value, $match) === 1 ? $match[1] : $value;

        return preg_match(self::KEY_PATTERN, $candidate) === 1
            ? KeyResult::valid($candidate)
            : KeyResult::invalid();
    }
}
