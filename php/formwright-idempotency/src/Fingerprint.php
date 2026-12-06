<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * The fingerprint of a request (FR-3 of the protocol): the hex SHA-256 of the method, the
 * target and the canonical body.
 */
final class Fingerprint
{
    private const CRLF = "\r\n";

    private function __construct()
    {
    }

    /**
     * The boundary of a `multipart/form-data` content type. The media type compare and the
     * parameter name compare ignore case. A boundary in quotes loses its quotes.
     *
     * @param  string|null  $contentType  The value of the `Content-Type` header.
     * @return string|null The boundary, or null for another media type or no boundary parameter.
     */
    public static function boundaryOf(?string $contentType): ?string
    {
        if ($contentType === null || $contentType === '') {
            return null;
        }
        $parameters = explode(';', $contentType);
        $type = array_shift($parameters);
        if (strtolower(trim((string) $type)) !== 'multipart/form-data') {
            return null;
        }
        foreach ($parameters as $parameter) {
            $equals = strpos($parameter, '=');
            if ($equals === false || strtolower(trim(substr($parameter, 0, $equals))) !== 'boundary') {
                continue;
            }
            $value = trim(substr($parameter, $equals + 1));
            if (strlen($value) >= 2 && str_starts_with($value, '"') && str_ends_with($value, '"')) {
                $value = substr($value, 1, -1);
            }

            return $value === '' ? null : $value;
        }

        return null;
    }

    /**
     * Splits a `multipart/form-data` body into its parts, without the boundary lines (FR-3a of
     * the protocol). A browser makes a new boundary for each send, so the fingerprint uses the
     * parts only.
     *
     * @param  string  $body  The raw body.
     * @param  string  $boundary  The boundary from {@see boundaryOf()}.
     * @return list<string>|null The bytes of each part (headers and content), or null when the
     *                           body has no delimiter or no closing delimiter.
     */
    public static function multipartParts(string $body, string $boundary): ?array
    {
        $parts = [];
        $split = self::split($body, $boundary, function (int $start, int $end) use ($body, &$parts): void {
            $parts[] = substr($body, $start, $end - $start);
        });

        return $split ? $parts : null;
    }

    /**
     * The fingerprint of a request: the hex SHA-256 of the method, the target and the body,
     * with a line feed between each part. For `multipart/form-data`, the body is
     * `multipart/form-data` LF, then the hex SHA-256 of each part and LF.
     *
     * @param  string  $method  The request method. It is put in upper case.
     * @param  string  $target  The request target as received: the path and the query string.
     * @param  string|null  $contentType  The `Content-Type` header, if any.
     * @param  string  $body  The raw body bytes.
     * @return string 64 lower-case hex characters.
     */
    public static function fingerprint(string $method, string $target, ?string $contentType, string $body): string
    {
        $boundary = self::boundaryOf($contentType);
        if ($boundary !== null) {
            $digests = [];
            $split = self::split($body, $boundary, function (int $start, int $end) use ($body, &$digests): void {
                $digests[] = hash('sha256', substr($body, $start, $end - $start));
            });
            if ($split) {
                return self::fromPartDigests($method, $target, $digests);
            }
        }
        $context = hash_init('sha256');
        hash_update($context, strtoupper($method)."\n".$target."\n");
        hash_update($context, $body);

        return hash_final($context);
    }

    /**
     * The fingerprint of a multipart request from the digest of each part. The adapters use it
     * when PHP parsed the body before the middleware (see {@see ParsedForm}).
     *
     * @param  string  $method  The request method. It is put in upper case.
     * @param  string  $target  The request target as received.
     * @param  list<string>  $digests  The hex SHA-256 of each part, in order.
     * @return string 64 lower-case hex characters.
     */
    public static function fromPartDigests(string $method, string $target, array $digests): string
    {
        $canonical = "multipart/form-data\n";
        foreach ($digests as $digest) {
            $canonical .= $digest."\n";
        }

        return hash('sha256', strtoupper($method)."\n".$target."\n".$canonical);
    }

    /**
     * Finds each part. Calls `$part` with the start and the end offset of each part.
     *
     * @param  callable(int, int): void  $part
     * @return bool false when the split fails.
     */
    private static function split(string $body, string $boundary, callable $part): bool
    {
        $delimiter = '--'.$boundary;
        $next = self::CRLF.$delimiter;
        $length = strlen($body);
        if (str_starts_with($body, $delimiter)) {
            $position = 0;
        } else {
            $found = strpos($body, $next);
            if ($found === false) {
                return false;
            }
            $position = $found + 2;
        }
        $found = [];
        for (;;) {
            $position += strlen($delimiter);
            if (substr($body, $position, 2) === '--') {
                foreach ($found as [$start, $end]) {
                    $part($start, $end);
                }

                return true;
            }
            if ($position > $length) {
                return false;
            }
            $lineEnd = strpos($body, self::CRLF, $position);
            if ($lineEnd === false) {
                return false;
            }
            $start = $lineEnd + 2;
            $end = $start > $length ? false : strpos($body, $next, $start);
            if ($end === false) {
                return false;
            }
            $found[] = [$start, $end];
            $position = $end + 2;
        }
    }
}
