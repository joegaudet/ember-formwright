<?php

declare(strict_types=1);

use Formwright\Idempotency\Laravel\Tests\TestCase;

uses(TestCase::class)->in(__DIR__);

const KEY = '8e03978e-40d5-43e8-bc93-6894a57f9324';
const DOCS = 'https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md';

/**
 * The headers of a JSON request with the key.
 *
 * @return array<string, string>
 */
function withKey(array $more = []): array
{
    return ['Idempotency-Key' => '"'.KEY.'"', 'Content-Type' => 'application/json', ...$more];
}

/**
 * The server variables of request headers, for `call()`, which does not read `withHeaders()`.
 *
 * @param  array<string, string>  $headers
 * @return array<string, string>
 */
function serverVars(array $headers): array
{
    $server = [];
    foreach ($headers as $name => $value) {
        $name = strtoupper(str_replace('-', '_', $name));
        $server[in_array($name, ['CONTENT_TYPE', 'CONTENT_LENGTH'], true) ? $name : "HTTP_{$name}"] = $value;
    }

    return $server;
}
