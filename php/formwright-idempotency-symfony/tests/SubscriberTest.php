<?php

declare(strict_types=1);

// The event subscriber of the bundle in a Symfony app.

use Formwright\Idempotency\IdempotencyEvent;
use Formwright\Idempotency\Symfony\Tests\Support\ArrayLogger;
use Formwright\Idempotency\Symfony\Tests\Support\EventList;
use Formwright\Idempotency\Symfony\Tests\TestKernel;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\HttpFoundation\Request;

test('FR-6 and FR-7: a retry gets the saved response, and the handler runs one time', function () {
    $app = app();
    $first = send($app);
    expect($first->getStatusCode())->toBe(201);
    expect($first->headers->has('Idempotent-Replayed'))->toBeFalse();
    $retry = send($app);
    expect($retry->getStatusCode())->toBe(201);
    expect($retry->headers->get('Idempotent-Replayed'))->toBe('true');
    expect($retry->headers->get('Location'))->toBe('/orders/41');
    expect($retry->getContent())->toBe($first->getContent());
    expect(TestKernel::$count)->toBe(1);
});

test('NFR-2: a replay has no Set-Cookie and no X-Request-Id', function () {
    $app = app();
    expect(send($app)->headers->getCookies())->toHaveCount(1);
    $retry = send($app);
    expect($retry->headers->getCookies())->toBe([]);
    expect($retry->headers->has('X-Request-Id'))->toBeFalse();
});

test('FR-9: a key with another body gets 422 key-reused', function () {
    $app = app();
    send($app, '{"qty":1}');
    $reused = send($app, '{"qty":2}');
    expect($reused->getStatusCode())->toBe(422);
    expect($reused->headers->get('Content-Type'))->toBe('application/problem+json');
    expect($reused->headers->get('Content-Language'))->toBe('en');
    expect(json($reused)['type'])->toBe(DOCS.'#key-reused');
    expect(TestKernel::$count)->toBe(1);
});

test('FR-8: the same request while the first one runs gets 409 in-flight', function () {
    $response = send(app(), uri: '/again');
    expect($response->getStatusCode())->toBe(201);
    expect(json($response))->toBe(['inner' => 409, 'type' => DOCS.'#in-progress']);
    expect(TestKernel::$count)->toBe(1);
});

test('FR-10: the route default _idempotency: required refuses a request with no key', function () {
    $response = send(app(), headers: ['Content-Type' => 'application/json'], uri: '/payments');
    expect($response->getStatusCode())->toBe(400);
    expect(json($response)['type'])->toBe(DOCS.'#missing-key');
    expect(TestKernel::$count)->toBe(0);
});

test('FR-10: the required option lists paths', function () {
    $app = app(['store' => 'memory', 'required' => ['/orders']]);
    expect(send($app, headers: ['Content-Type' => 'application/json'])->getStatusCode())->toBe(400);
});

test('FR-10: required: true refuses each route with no key', function () {
    $app = app(['store' => 'memory', 'required' => true]);
    expect(send($app, headers: ['Content-Type' => 'application/json'])->getStatusCode())->toBe(400);
});

test('FR-10: the route default _idempotency: optional wins over required: true', function () {
    $app = app(['store' => 'memory', 'required' => true]);
    expect(send($app, headers: ['Content-Type' => 'application/json'], uri: '/optional')->getStatusCode())->toBe(201);
});

test('the route default _idempotency: false turns the protection off', function () {
    $app = app(['store' => 'memory', 'required' => true]);
    send($app, uri: '/off');
    expect(send($app, uri: '/off')->headers->has('Idempotent-Replayed'))->toBeFalse();
    expect(TestKernel::$count)->toBe(2);
});

test('FR-10: a key out of the format gets 400 invalid-key', function () {
    $response = send(app(), headers: ['Idempotency-Key' => '"abc"']);
    expect($response->getStatusCode())->toBe(400);
    expect(json($response)['type'])->toBe(DOCS.'#invalid-key');
});

test('FR-11: the default scope is the user identifier of the security token', function () {
    $app = app();
    send($app, headers: withKey(['X-User' => 'alice']));
    expect(send($app, headers: withKey(['X-User' => 'bob']))->headers->has('Idempotent-Replayed'))->toBeFalse();
    expect(send($app, headers: withKey(['X-User' => 'alice']))->headers->get('Idempotent-Replayed'))->toBe('true');
    expect(TestKernel::$count)->toBe(2);
});

test('FR-11: with no user, the Authorization header is the scope', function () {
    $app = app();
    send($app, headers: withKey(['Authorization' => 'Bearer a']));
    expect(send($app, headers: withKey(['Authorization' => 'Bearer b']))->headers->has('Idempotent-Replayed'))->toBeFalse();
    expect(send($app, headers: withKey(['Authorization' => 'Bearer a']))->headers->get('Idempotent-Replayed'))->toBe('true');
});

test('FR-11: an app with no security component uses the Authorization header', function () {
    $app = app(security: false);
    send($app, headers: withKey(['Authorization' => 'Bearer a']));
    expect(send($app, headers: withKey(['Authorization' => 'Bearer b']))->headers->has('Idempotent-Replayed'))->toBeFalse();
    expect(TestKernel::$count)->toBe(2);
});

test('FR-11: the scope option names a service that gives the principal', function () {
    $app = app(['store' => 'memory', 'scope' => 'test.scope']);
    send($app, headers: withKey(['X-Tenant' => 'north', 'X-User' => 'alice']));
    expect(send($app, headers: withKey(['X-Tenant' => 'south', 'X-User' => 'alice']))->headers->has('Idempotent-Replayed'))->toBeFalse();
    expect(send($app, headers: withKey(['X-Tenant' => 'north', 'X-User' => 'bob']))->headers->get('Idempotent-Replayed'))->toBe('true');
    expect(TestKernel::$count)->toBe(2);
});

test('FR-12: an exception releases the key', function () {
    $app = app();
    expect(send($app, headers: withKey(['X-Throw' => '1']))->getStatusCode())->toBe(500);
    $retry = send($app);
    expect($retry->getStatusCode())->toBe(201);
    expect($retry->headers->has('Idempotent-Replayed'))->toBeFalse();
    expect(TestKernel::$count)->toBe(2);
});

test('FR-12: an exception releases the key also with save_server_errors', function () {
    $app = app(['store' => 'memory', 'save_server_errors' => true]);
    expect(send($app, headers: withKey(['X-Throw' => '1']))->getStatusCode())->toBe(500);
    expect(send($app)->getStatusCode())->toBe(201);
    expect(TestKernel::$count)->toBe(2);
});

test('FR-12: a 500 releases the key', function () {
    $app = app();
    expect(send($app, headers: withKey(['X-Status' => '500']))->getStatusCode())->toBe(500);
    expect(send($app)->getStatusCode())->toBe(201);
    expect(TestKernel::$count)->toBe(2);
});

test('FR-12: save_server_errors saves a 500', function () {
    $app = app(['store' => 'memory', 'save_server_errors' => true]);
    send($app, headers: withKey(['X-Status' => '500']));
    $retry = send($app);
    expect($retry->getStatusCode())->toBe(500);
    expect($retry->headers->get('Idempotent-Replayed'))->toBe('true');
    expect(TestKernel::$count)->toBe(1);
});

test('a PUT has no protection with the default methods', function () {
    $app = app();
    send($app, method: 'PUT');
    expect(send($app, method: 'PUT')->headers->has('Idempotent-Replayed'))->toBeFalse();
    expect(TestKernel::$count)->toBe(2);
});

test('the methods option protects PUT', function () {
    $app = app(['store' => 'memory', 'methods' => ['POST', 'PUT']]);
    send($app, method: 'PUT');
    expect(send($app, method: 'PUT')->headers->get('Idempotent-Replayed'))->toBe('true');
});

test('the other options come from the config', function () {
    $app = app(['store' => 'memory', 'max_response_bytes' => 10, 'save_headers' => ['X-Request-Id']]);
    send($app);
    $retry = send($app);
    expect($retry->headers->get('X-Request-Id'))->toBe('1');
    expect($retry->getContent())->toBe('');
});

test('a streamed response is saved and replayed', function () {
    $app = app();
    $first = send($app, uri: '/stream');
    expect($first->getContent())->toBe('part one, part two');
    $retry = send($app, uri: '/stream');
    expect($retry->headers->get('Idempotent-Replayed'))->toBe('true');
    expect($retry->getContent())->toBe('part one, part two');
    expect(TestKernel::$count)->toBe(1);
});

test('a multipart form with a file gets a replay, and another value gets 422', function () {
    $app = app();
    $file = tempnam(sys_get_temp_dir(), 'note');
    file_put_contents($file, 'Leave at the door.');
    $form = function (string $qty) use ($app, $file) {
        $request = Request::create('/orders', 'POST', ['sku' => 'TBL-OAK-180', 'qty' => $qty], [], [
            'note' => new UploadedFile($file, 'note.txt', 'text/plain', test: true),
        ], [
            'HTTP_IDEMPOTENCY_KEY' => KEY,
            'CONTENT_TYPE' => 'multipart/form-data; boundary=----FormBoundaryA1b2C3d4',
        ]);
        $response = $app->handle($request);
        $app->terminate($request, $response);

        return $response;
    };
    $first = $form('1');
    expect($first->getStatusCode())->toBe(201);
    expect(json($first)['sku'])->toBe('TBL-OAK-180');
    expect($form('1')->headers->get('Idempotent-Replayed'))->toBe('true');
    expect($form('2')->getStatusCode())->toBe(422);
    expect(TestKernel::$count)->toBe(1);
    unlink($file);
});

test('a sub-request has no protection of its own', function () {
    $app = app();
    $sub = Request::create('/orders', 'POST', server: ['HTTP_IDEMPOTENCY_KEY' => '"'.KEY.'"'], content: '{}');
    $app->handle($sub, \Symfony\Component\HttpKernel\HttpKernelInterface::SUB_REQUEST);
    $again = $app->handle($sub, \Symfony\Component\HttpKernel\HttpKernelInterface::SUB_REQUEST);
    expect($again->headers->has('Idempotent-Replayed'))->toBeFalse();
    expect(TestKernel::$count)->toBe(2);
});

test('the default onEvent writes a debug line to the logger', function () {
    $app = app();
    send($app);
    $lines = array_map(fn (array $line) => [$line[0], $line[1]], service($app, 'logger')->lines);
    expect($lines)->toContain(['debug', '[idempotency] claimed POST /orders']);
    expect($lines)->toContain(['debug', '[idempotency] saved POST /orders']);
    expect(service($app, 'logger'))->toBeInstanceOf(ArrayLogger::class);
});

test('the on_event option names a service that gets each event', function () {
    $app = app(['store' => 'memory', 'on_event' => 'test.on_event']);
    send($app);
    send($app);
    $events = service($app, 'test.on_event');
    expect($events)->toBeInstanceOf(EventList::class);
    expect(array_map(fn (IdempotencyEvent $event) => $event->type, $events->events))->toBe(['claimed', 'saved', 'replayed']);
});
