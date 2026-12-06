<?php

declare(strict_types=1);

require_once __DIR__.'/Stores/StoreSuite.php';

/**
 * Loads one file of protocol/vectors from the repository, with no copy (NFR-1 of the protocol).
 *
 * @return array<string, mixed>
 */
function vectors(string $name): array
{
    $file = __DIR__.'/../../../protocol/vectors/'.$name.'.json';

    return json_decode((string) file_get_contents($file), true, 512, JSON_THROW_ON_ERROR);
}

/**
 * The body of a vector case: UTF-8 text in `body`, or bytes in `bodyBase64`.
 *
 * @param  array<string, mixed>  $case
 */
function vectorBody(array $case): string
{
    if (array_key_exists('bodyBase64', $case)) {
        return (string) base64_decode((string) $case['bodyBase64'], true);
    }

    return (string) ($case['body'] ?? '');
}
