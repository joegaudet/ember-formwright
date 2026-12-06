<?php

declare(strict_types=1);

// The engine with no framework: the options, the default event output, and the fingerprint of
// a multipart body that PHP parsed before the middleware.

use Formwright\Idempotency\EngineOptions;
use Formwright\Idempotency\EngineRequest;
use Formwright\Idempotency\Fingerprint;
use Formwright\Idempotency\IdempotencyEngine;
use Formwright\Idempotency\IdempotencyEvent;
use Formwright\Idempotency\ParsedFile;
use Formwright\Idempotency\ParsedForm;
use Formwright\Idempotency\SavedResponse;
use Formwright\Idempotency\Store\MemoryStore;
use Psr\Log\AbstractLogger;

final class ArrayLogger extends AbstractLogger
{
    /** @var list<array{0: string, 1: string, 2: array<string, mixed>}> */
    public array $lines = [];

    public function log($level, string|Stringable $message, array $context = []): void
    {
        $this->lines[] = [(string) $level, (string) $message, $context];
    }
}

/**
 * @param  array<string, mixed>  $overrides
 */
function engineRequest(array $overrides = []): EngineRequest
{
    return new EngineRequest(
        method: $overrides['method'] ?? 'POST',
        path: $overrides['path'] ?? '/orders',
        target: $overrides['target'] ?? '/orders',
        key: array_key_exists('key', $overrides) ? $overrides['key'] : '"8e03978e-40d5-43e8-bc93-6894a57f9324"',
        contentType: $overrides['contentType'] ?? 'application/json',
        contentLength: $overrides['contentLength'] ?? null,
        scope: $overrides['scope'] ?? fn () => 'anonymous',
        body: $overrides['body'] ?? fn () => '{"qty":1}',
        required: $overrides['required'] ?? null,
    );
}

/** The conformance multipart body (cases.ts), in the format of a browser. */
function browserMultipart(string $boundary, string $qty = '1'): string
{
    return implode("\r\n", [
        "--{$boundary}",
        'Content-Disposition: form-data; name="sku"',
        '',
        'TBL-OAK-180',
        "--{$boundary}",
        'Content-Disposition: form-data; name="qty"',
        '',
        $qty,
        "--{$boundary}",
        'Content-Disposition: form-data; name="note"; filename="note.txt"',
        'Content-Type: text/plain',
        '',
        'Leave at the door.',
        "--{$boundary}--",
        '',
    ]);
}

describe('EngineOptions', function () {
    test('has the defaults of the protocol', function () {
        $options = new EngineOptions(store: new MemoryStore());
        expect($options->methods)->toBe(['POST', 'PATCH']);
        expect($options->ttl)->toBe(86_400_000);
        expect($options->lockTimeout)->toBe(60_000);
        expect($options->saveServerErrors)->toBeFalse();
        expect($options->maxBodyBytes)->toBe(10_485_760);
        expect($options->maxResponseBytes)->toBe(1_048_576);
        expect($options->saveHeaders)->toBe([]);
        expect($options->isRequired('/orders', 'POST'))->toBeFalse();
    });

    test('reads a config array with snake_case or camelCase keys', function () {
        $store = new MemoryStore();
        $options = EngineOptions::fromArray($store, [
            'methods' => ['post', 'PUT'],
            'required' => ['/required'],
            'ttl' => 2_000,
            'lock_timeout' => 3_000,
            'save_server_errors' => true,
            'maxBodyBytes' => 2_048,
            'max_response_bytes' => 1_024,
            'save_headers' => ['X-Saved'],
        ]);
        expect($options->store)->toBe($store);
        expect($options->methods)->toBe(['POST', 'PUT']);
        expect($options->isRequired('/required', 'POST'))->toBeTrue();
        expect($options->isRequired('/other', 'POST'))->toBeFalse();
        expect([$options->ttl, $options->lockTimeout, $options->maxBodyBytes, $options->maxResponseBytes])
            ->toBe([2_000, 3_000, 2_048, 1_024]);
        expect($options->saveServerErrors)->toBeTrue();
        expect($options->saveHeaders)->toBe(['X-Saved']);
    });

    test('refuses an unknown key, so a typo does not pass', function () {
        EngineOptions::fromArray(new MemoryStore(), ['lock_time_out' => 1]);
    })->throws(InvalidArgumentException::class);
});

describe('the default onEvent', function () {
    test('with a logger, writes a debug line for each event and a warning for too-large', function () {
        $logger = new ArrayLogger();
        $engine = new IdempotencyEngine(new EngineOptions(store: new MemoryStore(), logger: $logger, maxBodyBytes: 4));
        $engine->begin(engineRequest(['body' => fn () => '{"a":1}']));
        $begin = $engine->begin(engineRequest(['body' => fn () => '{}']));
        $engine->finish($begin->ticket, new SavedResponse(201, [], ''));

        expect(array_map(fn ($line) => [$line[0], $line[1]], $logger->lines))->toBe([
            ['warning', '[idempotency] POST /orders: the body is over maxBodyBytes, so the request has no protection.'],
            ['debug', '[idempotency] claimed POST /orders'],
            ['debug', '[idempotency] saved POST /orders'],
        ]);
        expect($logger->lines[1][2]['storeKey'])->toMatch('/^[0-9a-f]{64}$/');
        expect($logger->lines[1][2]['duration'])->toBeFloat();
    });

    test('with a logger, warns about the anonymous scope on a required route one time', function () {
        $logger = new ArrayLogger();
        $engine = new IdempotencyEngine(new EngineOptions(store: new MemoryStore(), logger: $logger, required: true));
        $engine->begin(engineRequest(['path' => '/payments']));
        $engine->begin(engineRequest(['path' => '/refunds']));
        $warnings = array_values(array_filter($logger->lines, fn ($line) => $line[0] === 'warning'));
        expect(count($warnings))->toBe(1);
        expect($warnings[0][1])->toContain('a required route has the anonymous scope');
    });

    test('with no logger, writes to the PHP error log for too-large and anonymous-scope only', function () {
        $log = tempnam(sys_get_temp_dir(), 'fw-idem-log');
        $previous = ini_set('error_log', $log);
        try {
            $engine = new IdempotencyEngine(new EngineOptions(store: new MemoryStore(), required: true, maxBodyBytes: 4));
            $engine->begin(engineRequest(['body' => fn () => '{"a":1}']));
            $engine->begin(engineRequest(['body' => fn () => '{}']));
            $engine->begin(engineRequest(['key' => null]));
        } finally {
            ini_set('error_log', (string) $previous);
        }
        $lines = array_values(array_filter(explode("\n", (string) file_get_contents($log))));
        unlink($log);
        expect(count($lines))->toBe(2);
        expect($lines[0])->toContain('[idempotency] POST /orders: the body is over maxBodyBytes');
        expect($lines[1])->toContain('[idempotency] POST /orders: a required route has the anonymous scope');
    });
});

describe('IdempotencyEngine', function () {
    test('a request can make a route required', function () {
        $engine = new IdempotencyEngine(new EngineOptions(store: new MemoryStore(), onEvent: fn () => null));
        $begin = $engine->begin(engineRequest(['key' => null, 'required' => true]));
        expect($begin->action)->toBe('respond');
        expect($begin->response->status)->toBe(400);
    });

    test('a request can make a required route optional', function () {
        $engine = new IdempotencyEngine(new EngineOptions(store: new MemoryStore(), required: true, onEvent: fn () => null));
        expect($engine->begin(engineRequest(['key' => null, 'required' => false]))->action)->toBe('pass');
    });

    test('the engine reads the body and the scope only for a protected request', function () {
        $reads = 0;
        $engine = new IdempotencyEngine(new EngineOptions(store: new MemoryStore(), onEvent: fn () => null));
        $request = function (array $o) use (&$reads) {
            return engineRequest([
            ...$o,
            'body' => function () use (&$reads) {
                $reads++;

                return '{}';
            },
            'scope' => function () use (&$reads) {
                $reads++;

                return 'anonymous';
            },
            ]);
        };
        $engine->begin($request(['method' => 'GET']));
        $engine->begin($request(['key' => null]));
        $engine->begin($request(['key' => '"abc"']));
        expect($reads)->toBe(0);
        $engine->begin($request([]));
        expect($reads)->toBe(2);
    });

    test('an event has the method in upper case', function () {
        $events = [];
        $engine = new IdempotencyEngine(new EngineOptions(
            store: new MemoryStore(),
            onEvent: function (IdempotencyEvent $e) use (&$events) {
                $events[] = $e;
            },
        ));
        $engine->begin(engineRequest(['method' => 'post']));
        expect($events[0]->method)->toBe('POST');
    });
});

describe('ParsedForm', function () {
    test('a form in the format of a browser gives the fingerprint of the raw body', function () {
        $file = tempnam(sys_get_temp_dir(), 'fw-idem');
        file_put_contents($file, 'Leave at the door.');
        $form = new ParsedForm(
            ['sku' => 'TBL-OAK-180', 'qty' => '1'],
            [new ParsedFile('note', 'note.txt', 'text/plain', UPLOAD_ERR_OK, path: $file)],
        );
        $boundary = '----FormBoundaryA1b2C3d4';
        $raw = Fingerprint::fingerprint('POST', '/orders', "multipart/form-data; boundary={$boundary}", browserMultipart($boundary));
        expect(Fingerprint::fromPartDigests('POST', '/orders', $form->digests()))->toBe($raw);
        expect($form->size())->toBe(strlen('TBL-OAK-180') + 1 + 18);
        unlink($file);
    });

    test('nested fields keep the names of PHP', function () {
        $form = new ParsedForm(['order' => ['lines' => [['sku' => 'A'], ['sku' => 'B']]], 'note' => null], []);
        expect($form->digests())->toBe([
            hash('sha256', "Content-Disposition: form-data; name=\"order[lines][0][sku]\"\r\n\r\nA"),
            hash('sha256', "Content-Disposition: form-data; name=\"order[lines][1][sku]\"\r\n\r\nB"),
            hash('sha256', "Content-Disposition: form-data; name=\"note\"\r\n\r\n"),
        ]);
    });

    test('a file with an upload error has an empty content and the error code', function () {
        $form = new ParsedForm([], [new ParsedFile('doc', '', '', UPLOAD_ERR_NO_FILE)]);
        expect($form->digests())->toBe([
            hash('sha256', "Content-Disposition: form-data; name=\"doc\"; filename=\"\"\r\nX-Upload-Error: 4\r\n\r\n"),
        ]);
    });

    test('another file content gives another digest', function () {
        $one = tempnam(sys_get_temp_dir(), 'fw-idem');
        $two = tempnam(sys_get_temp_dir(), 'fw-idem');
        file_put_contents($one, 'one');
        file_put_contents($two, 'two');
        $digest = fn (string $path) => (new ParsedForm([], [new ParsedFile('f', 'a.txt', 'text/plain', UPLOAD_ERR_OK, path: $path)]))->digests();
        expect($digest($one))->not->toBe($digest($two));
        unlink($one);
        unlink($two);
    });
});
