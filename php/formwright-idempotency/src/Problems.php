<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

use InvalidArgumentException;

/**
 * The four problems of the protocol (FR-7), as RFC 9457 bodies.
 */
final class Problems
{
    /** The base of each problem type: the guide page. */
    public const PROBLEM_TYPE_BASE = 'https://ember-workbench.dev/formwright/guide/going-further/idempotency.md';

    /**
     * The title, the status and the detail of each problem. The title and the detail of
     * `missing-key`, `in-progress` and `key-reused` are the text of
     * draft-ietf-httpapi-idempotency-key-header-09, section 2.7.
     */
    private const TEXT = [
        'missing-key' => [
            400,
            'Idempotency-Key is missing',
            'This operation is idempotent and it requires correct usage of Idempotency Key.',
        ],
        'invalid-key' => [
            400,
            'Idempotency-Key is not valid',
            'An Idempotency-Key is a string of 16 to 255 characters from A-Z, a-z, 0-9, ".", "_", ":" and "-".',
        ],
        'in-progress' => [
            409,
            'A request is outstanding for this Idempotency-Key',
            'A request with the same Idempotency-Key for the same operation is being processed or is outstanding.',
        ],
        'key-reused' => [
            422,
            'Idempotency-Key is already used',
            'This operation is idempotent and it requires correct usage of Idempotency Key. Idempotency Key must not be reused across different payloads of this operation.',
        ],
    ];

    private function __construct()
    {
    }

    /**
     * The body of a problem.
     *
     * @param  'missing-key'|'invalid-key'|'in-progress'|'key-reused'  $name
     * @return array{type: string, title: string, status: int, detail: string}
     */
    public static function details(string $name): array
    {
        if (! isset(self::TEXT[$name])) {
            throw new InvalidArgumentException("No problem {$name}");
        }
        [$status, $title, $detail] = self::TEXT[$name];

        return [
            'type' => self::PROBLEM_TYPE_BASE.'#'.$name,
            'title' => $title,
            'status' => $status,
            'detail' => $detail,
        ];
    }

    /**
     * The response of a problem: its status, `application/problem+json`,
     * `Content-Language: en`, `Retry-After: 1` for `in-progress`, and the JSON body.
     *
     * @param  'missing-key'|'invalid-key'|'in-progress'|'key-reused'  $name
     */
    public static function problemResponse(string $name): SavedResponse
    {
        $details = self::details($name);
        $headers = [
            ['content-type', 'application/problem+json'],
            ['content-language', 'en'],
        ];
        if ($name === 'in-progress') {
            $headers[] = ['retry-after', '1'];
        }

        return new SavedResponse(
            $details['status'],
            $headers,
            json_encode($details, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        );
    }
}
