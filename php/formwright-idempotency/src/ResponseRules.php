<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * What a record keeps of a response (FR-5 and FR-6 of the protocol).
 */
final class ResponseRules
{
    /** The response headers that a record keeps. `saveHeaders` adds more. */
    public const SAVED_HEADERS = [
        'content-type',
        'content-language',
        'location',
        'etag',
        'last-modified',
        'cache-control',
        'link',
    ];

    /** The response headers that a record never keeps, also when `saveHeaders` names them. */
    public const NEVER_SAVED_HEADERS = ['set-cookie', 'content-length', 'transfer-encoding'];

    /** The header that marks a replay. */
    public const REPLAYED_HEADER = ['Idempotent-Replayed', 'true'];

    private function __construct()
    {
    }

    /**
     * What the middleware does with a record after the handler. A 5xx, a 408, a 425 and a 429
     * release the record, so that a retry runs the handler again. Each other status is saved.
     *
     * @param  int  $status  The status of the handler response.
     * @param  bool  $saveServerErrors  Save a 5xx too, as Stripe does.
     * @return 'save'|'release'
     */
    public static function saveDecision(int $status, bool $saveServerErrors = false): string
    {
        if ($status === 408 || $status === 425 || $status === 429) {
            return 'release';
        }
        if ($status >= 500 && ! $saveServerErrors) {
            return 'release';
        }

        return 'save';
    }

    /**
     * The headers that a record keeps, from the headers of a response.
     *
     * @param  iterable<array{0: string, 1: string}>  $headers  The name and the value of each
     *                                                          response header.
     * @param  list<string>  $saveHeaders  More names to keep, in any case.
     * @return list<array{0: string, 1: string}> The kept headers, with lower-case names, in the
     *                                           order of the response.
     */
    public static function savedHeaders(iterable $headers, array $saveHeaders = []): array
    {
        $keep = array_fill_keys(self::SAVED_HEADERS, true);
        foreach ($saveHeaders as $name) {
            $keep[strtolower($name)] = true;
        }
        foreach (self::NEVER_SAVED_HEADERS as $name) {
            unset($keep[$name]);
        }
        $out = [];
        foreach ($headers as [$name, $value]) {
            $lower = strtolower($name);
            if (isset($keep[$lower])) {
                $out[] = [$lower, $value];
            }
        }

        return $out;
    }

    /**
     * Whether a record keeps the body of a response.
     *
     * @param  int  $bytes  The size of the body.
     * @param  int  $maxResponseBytes  The limit.
     * @return bool true when the body is at the limit or under it.
     */
    public static function fitsResponseLimit(int $bytes, int $maxResponseBytes): bool
    {
        return $bytes <= $maxResponseBytes;
    }
}
