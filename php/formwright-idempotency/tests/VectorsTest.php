<?php

declare(strict_types=1);

// Each pure part of the engine against the shared vectors in protocol/vectors. The engines of
// the other languages load the same files.

use Formwright\Idempotency\Defaults;
use Formwright\Idempotency\Fingerprint;
use Formwright\Idempotency\Key;
use Formwright\Idempotency\Problems;
use Formwright\Idempotency\ResponseRules;
use Formwright\Idempotency\Scope;

/**
 * The cases of a vector list, keyed by name, for a Pest dataset.
 *
 * @param  list<array<string, mixed>>  $cases
 * @return array<string, array{0: array<string, mixed>}>
 */
function named(array $cases, string $prefix = ''): array
{
    $out = [];
    foreach ($cases as $case) {
        $out[$prefix.($case['name'] ?? json_encode($case))] = [$case];
    }

    return $out;
}

test('protocol/VERSION is 1', function () {
    expect(trim((string) file_get_contents(__DIR__.'/../../../protocol/VERSION')))
        ->toBe((string) Defaults::PROTOCOL_VERSION);
});

describe('keys.json', function () {
    test('parses the header', function (array $case) {
        expect(Key::parseKey($case['header'])->toArray())->toBe($case['expected']);
    })->with(named(vectors('keys')['cases']));
});

describe('store-key.json', function () {
    test('makes the scope', function (array $case) {
        expect(Scope::defaultScope($case['user'], $case['authorization']))->toBe($case['expected']);
    })->with(named(vectors('store-key')['scopes']));

    test('makes the store key', function (array $case) {
        expect(Scope::storeKey($case['scope'], $case['method'], $case['path'], $case['key']))
            ->toBe($case['expected']);
        expect(hash('sha256', $case['input']))->toBe($case['expected']);
    })->with(named(vectors('store-key')['storeKeys']));
});

describe('fingerprint.json', function () {
    test('makes the fingerprint', function (array $case) {
        $body = vectorBody($case);
        expect(Fingerprint::fingerprint($case['method'], $case['target'], $case['contentType'], $body))
            ->toBe($case['expected']['fingerprint']);

        $boundary = Fingerprint::boundaryOf($case['contentType']);
        $parts = $boundary === null ? null : Fingerprint::multipartParts($body, $boundary);
        expect($parts === null ? 'raw' : 'multipart')->toBe($case['expected']['canonical']);
        if ($parts !== null) {
            expect(array_map(fn (string $part) => hash('sha256', $part), $parts))
                ->toBe($case['expected']['partDigests']);
        }
    })->with(named(vectors('fingerprint')['cases']));
});

describe('response.json', function () {
    test('the replay header', function () {
        expect(ResponseRules::REPLAYED_HEADER)->toBe(vectors('response')['replayHeader']);
    });

    test('the defaults', function () {
        $defaults = vectors('response')['defaults'];
        expect(Defaults::METHODS)->toBe($defaults['methods']);
        expect(Defaults::TTL)->toBe($defaults['ttlSeconds'] * 1000);
        expect(Defaults::LOCK_TIMEOUT)->toBe($defaults['lockTimeoutSeconds'] * 1000);
        expect(Defaults::MAX_BODY_BYTES)->toBe($defaults['maxBodyBytes']);
        expect(Defaults::MAX_RESPONSE_BYTES)->toBe($defaults['maxResponseBytes']);
        expect(ResponseRules::SAVED_HEADERS)->toBe(vectors('response')['savedHeaders']);
        expect(ResponseRules::NEVER_SAVED_HEADERS)->toBe(vectors('response')['neverSaved']);
    });

    test('decides by the status', function (array $case) {
        expect(ResponseRules::saveDecision($case['status'], $case['saveServerErrors']))
            ->toBe($case['expected']);
    })->with(array_combine(
        array_map(
            fn (array $c) => "status {$c['status']}, saveServerErrors ".json_encode($c['saveServerErrors']),
            vectors('response')['statuses'],
        ),
        array_map(fn (array $c) => [$c], vectors('response')['statuses']),
    ));

    test('keeps the headers', function (array $case) {
        expect(ResponseRules::savedHeaders($case['headers'], $case['saveHeaders']))
            ->toBe($case['expected']);
    })->with(named(vectors('response')['headers']));

    test('keeps the body', function (array $case) {
        $kept = ResponseRules::fitsResponseLimit($case['bodyBytes'], $case['maxResponseBytes']);
        expect($kept ? 'kept' : 'empty')->toBe($case['expected']);
    })->with(named(vectors('response')['bodies']));
});

describe('problems.json', function () {
    test('answers the problem', function (array $problem) {
        $data = vectors('problems');
        $response = Problems::problemResponse($problem['name']);
        expect($response->status)->toBe($problem['status']);

        $headers = [];
        foreach ($response->headers as [$name, $value]) {
            $headers[$name] = $value;
        }
        $expected = array_change_key_case([...$data['headers'], ...$problem['headers']], CASE_LOWER);
        expect($headers)->toBe($expected);
        expect(json_decode($response->body, true))->toBe($problem['body']);
    })->with(named(vectors('problems')['problems']));
});
