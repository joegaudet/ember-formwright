<?php

declare(strict_types=1);

// The HttpFoundation adapter that the Laravel middleware and the Symfony subscriber share.

use Formwright\Idempotency\EngineOptions;
use Formwright\Idempotency\Fingerprint;
use Formwright\Idempotency\HttpFoundation\HttpFoundationAdapter;
use Formwright\Idempotency\IdempotencyEngine;
use Formwright\Idempotency\SavedResponse;
use Formwright\Idempotency\Scope;
use Formwright\Idempotency\Store\MemoryStore;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

function adapter(array $options = []): HttpFoundationAdapter
{
    return new HttpFoundationAdapter(new IdempotencyEngine(new EngineOptions(...[
        'store' => new MemoryStore(),
        'onEvent' => fn () => null,
        ...$options,
    ])));
}

function hfRequest(string $uri = '/orders', string $body = '{"qty":1}', array $server = []): Request
{
    return Request::create($uri, 'POST', server: [
        'CONTENT_TYPE' => 'application/json',
        'HTTP_IDEMPOTENCY_KEY' => '"8e03978e-40d5-43e8-bc93-6894a57f9324"',
        ...$server,
    ], content: $body);
}

$noUser = fn () => null;

test('the path, the target and the key come from the request as received', function () use ($noUser) {
    $request = HttpFoundationAdapter::engineRequest(hfRequest('/orders/caf%C3%A9?draft=1'), $noUser);
    expect($request->method)->toBe('POST');
    expect($request->path)->toBe('/orders/caf%C3%A9');
    expect($request->target)->toBe('/orders/caf%C3%A9?draft=1');
    expect($request->key)->toBe('"8e03978e-40d5-43e8-bc93-6894a57f9324"');
    expect($request->contentType)->toBe('application/json');
    expect(($request->body)())->toBe('{"qty":1}');
});

test('two header lines are joined, so the key is invalid', function () use ($noUser) {
    $request = hfRequest();
    $request->headers->set('Idempotency-Key', ['"aaaaaaaaaaaaaaaa"', '"bbbbbbbbbbbbbbbb"']);
    expect(HttpFoundationAdapter::engineRequest($request, $noUser)->key)
        ->toBe('"aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"');
});

test('the scope is the user, else the Authorization header', function () {
    $request = hfRequest(server: ['HTTP_AUTHORIZATION' => 'Bearer abc']);
    expect((HttpFoundationAdapter::engineRequest($request, fn () => 42)->scope)())->toBe('user:42');
    expect((HttpFoundationAdapter::engineRequest($request, fn () => null)->scope)())
        ->toBe(Scope::defaultScope(null, 'Bearer abc'));
});

test('a first request is saved, and a retry is a replay', function () use ($noUser) {
    $adapter = adapter();
    $begin = $adapter->begin(hfRequest(), $noUser);
    expect($begin->action)->toBe('proceed');
    $response = new Response('{"id":41}', 201, ['Location' => '/orders/41', 'Content-Type' => 'application/json']);
    $response->headers->setCookie(new Symfony\Component\HttpFoundation\Cookie('session', 'abc'));
    expect($adapter->finish($begin->ticket, $response))->toBe($response);

    $retry = $adapter->begin(hfRequest(), $noUser);
    expect($retry->action)->toBe('respond');
    $replay = HttpFoundationAdapter::toResponse($retry->response);
    expect($replay->getStatusCode())->toBe(201);
    expect($replay->getContent())->toBe('{"id":41}');
    expect($replay->headers->get('Location'))->toBe('/orders/41');
    expect($replay->headers->get('Idempotent-Replayed'))->toBe('true');
    expect($replay->headers->getCookies())->toBe([]);
});

test('a replay keeps each value of a repeated header', function () {
    $response = HttpFoundationAdapter::toResponse(new SavedResponse(200, [['link', '<a>'], ['link', '<b>']], ''));
    expect($response->headers->all('link'))->toBe(['<a>', '<b>']);
});

test('a streamed response is read, saved and sent', function () use ($noUser) {
    $adapter = adapter();
    $begin = $adapter->begin(hfRequest(), $noUser);
    $streamed = new StreamedResponse(function () {
        echo 'part one, ';
        echo 'part two';
    }, 201, ['Content-Type' => 'text/plain']);
    $sent = $adapter->finish($begin->ticket, $streamed);
    expect($sent->getContent())->toBe('part one, part two');
    expect($sent->headers->get('Content-Type'))->toBe('text/plain');

    $replay = HttpFoundationAdapter::toResponse($adapter->begin(hfRequest(), $noUser)->response);
    expect($replay->getContent())->toBe('part one, part two');
});

test('a streamed response keeps its headers and cookies, with no deprecated HttpFoundation call', function () use ($noUser) {
    $adapter = adapter();
    $begin = $adapter->begin(hfRequest(), $noUser);
    $streamed = new StreamedResponse(function () {
        echo 'streamed';
    }, 201, ['Content-Type' => 'text/plain', 'Cache-Control' => 'no-store', 'Link' => ['<a>', '<b>']]);
    $streamed->headers->setCookie(Cookie::create('session', 'a1'));

    // Symfony 8.1 deprecates a write to Response::$headers.
    $deprecations = [];
    set_error_handler(function (int $level, string $message) use (&$deprecations) {
        $deprecations[] = $message;

        return true;
    }, E_DEPRECATED | E_USER_DEPRECATED);
    try {
        $sent = $adapter->finish($begin->ticket, $streamed);
    } finally {
        restore_error_handler();
    }

    expect($deprecations)->toBe([]);
    expect($sent->getStatusCode())->toBe(201);
    expect($sent->getContent())->toBe('streamed');
    expect($sent->headers->allPreserveCase())->toBe($streamed->headers->allPreserveCase());
    expect($sent->headers->getCookies())->toHaveCount(1);
});

test('a multipart request that PHP parsed uses its fields and files', function () use ($noUser) {
    $path = tempnam(sys_get_temp_dir(), 'fw-idem');
    file_put_contents($path, 'Leave at the door.');
    $boundary = '----FormBoundaryA1b2C3d4';
    $request = Request::create(
        '/orders',
        'POST',
        ['sku' => 'TBL-OAK-180', 'qty' => '1'],
        [],
        ['note' => new UploadedFile($path, 'note.txt', 'text/plain', UPLOAD_ERR_OK, true)],
        [
            'CONTENT_TYPE' => "multipart/form-data; boundary={$boundary}",
            'HTTP_IDEMPOTENCY_KEY' => '8e03978e-40d5-43e8-bc93-6894a57f9324',
        ],
    );
    $begin = adapter(['onEvent' => function ($event) use (&$key) {
        $key = $event->storeKey;
    }])->begin($request, $noUser);
    expect($begin->action)->toBe('proceed');

    $form = (HttpFoundationAdapter::engineRequest($request, $noUser)->body)();
    $raw = implode("\r\n", [
        "--{$boundary}",
        'Content-Disposition: form-data; name="sku"',
        '',
        'TBL-OAK-180',
        "--{$boundary}",
        'Content-Disposition: form-data; name="qty"',
        '',
        '1',
        "--{$boundary}",
        'Content-Disposition: form-data; name="note"; filename="note.txt"',
        'Content-Type: text/plain',
        '',
        'Leave at the door.',
        "--{$boundary}--",
        '',
    ]);
    expect(Fingerprint::fromPartDigests('POST', '/orders', $form->digests()))
        ->toBe(Fingerprint::fingerprint('POST', '/orders', "multipart/form-data; boundary={$boundary}", $raw));
    unlink($path);
});

test('a request can make its route required', function () {
    $begin = adapter()->begin(Request::create('/orders', 'POST'), fn () => null, true);
    expect($begin->action)->toBe('respond');
    expect($begin->response->status)->toBe(400);
});
