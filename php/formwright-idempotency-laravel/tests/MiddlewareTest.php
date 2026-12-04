<?php

declare(strict_types=1);

// The route middleware `idempotent` in a Laravel app.

use Formwright\Idempotency\IdempotencyEvent;
use Formwright\Idempotency\Laravel\Idempotency;
use Formwright\Idempotency\Laravel\Idempotent;
use Formwright\Idempotency\Laravel\Tests\TestCase;
use Illuminate\Auth\GenericUser;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;

function send(TestCase $test, string $body = '{"qty":1}', array $headers = [], string $uri = '/orders', string $method = 'POST')
{
    return $test->call($method, $uri, server: serverVars($headers === [] ? withKey() : $headers), content: $body);
}

test('the provider registers the alias idempotent', function () {
    expect(app('router')->getMiddleware()['idempotent'] ?? null)->toBe(Idempotent::class);
});

test('FR-6 and FR-7: a retry gets the saved response, and the handler runs one time', function () {
    $first = send($this);
    $first->assertStatus(201)->assertHeaderMissing('Idempotent-Replayed');
    $retry = send($this);
    $retry->assertStatus(201)
        ->assertHeader('Idempotent-Replayed', 'true')
        ->assertHeader('Location', '/orders/41');
    expect($retry->getContent())->toBe($first->getContent());
    expect(TestCase::$count)->toBe(1);
});

test('NFR-2: a replay has no Set-Cookie and no X-Request-Id', function () {
    send($this)->assertCookie('session');
    $retry = send($this);
    expect($retry->headers->getCookies())->toBe([]);
    $retry->assertHeaderMissing('X-Request-Id');
});

test('FR-9: a key with another body gets 422 key-reused', function () {
    send($this, '{"qty":1}');
    $reused = send($this, '{"qty":2}');
    $reused->assertStatus(422)
        ->assertHeader('Content-Type', 'application/problem+json')
        ->assertHeader('Content-Language', 'en');
    expect($reused->json('type'))->toBe(DOCS.'#key-reused');
    expect(TestCase::$count)->toBe(1);
});

test('FR-10: idempotent:required refuses a request with no key', function () {
    $response = send($this, headers: ['Content-Type' => 'application/json'], uri: '/payments');
    $response->assertStatus(400);
    expect($response->json('type'))->toBe(DOCS.'#missing-key');
    expect(TestCase::$count)->toBe(0);
});

test('FR-10: the required option lists paths', function () {
    config(['idempotency.required' => ['/orders']]);
    send($this, headers: ['Content-Type' => 'application/json'])->assertStatus(400);
});

test('FR-10: idempotent:optional wins over required: true', function () {
    config(['idempotency.required' => true]);
    send($this, headers: ['Content-Type' => 'application/json'], uri: '/optional')->assertStatus(201);
});

test('FR-10: a key out of the format gets 400 invalid-key', function () {
    $response = send($this, headers: ['Idempotency-Key' => '"abc"']);
    $response->assertStatus(400);
    expect($response->json('type'))->toBe(DOCS.'#invalid-key');
});

test('FR-11: the default scope is Auth::id()', function () {
    $this->actingAs(new GenericUser(['id' => 7]));
    send($this);
    $this->actingAs(new GenericUser(['id' => 8]));
    send($this)->assertHeaderMissing('Idempotent-Replayed');
    $this->actingAs(new GenericUser(['id' => 7]));
    send($this)->assertHeader('Idempotent-Replayed', 'true');
    expect(TestCase::$count)->toBe(2);
});

test('FR-11: with no user, the Authorization header is the scope', function () {
    send($this, headers: withKey(['Authorization' => 'Bearer a']));
    send($this, headers: withKey(['Authorization' => 'Bearer b']))->assertHeaderMissing('Idempotent-Replayed');
    send($this, headers: withKey(['Authorization' => 'Bearer a']))->assertHeader('Idempotent-Replayed', 'true');
});

test('FR-11: scopeUsing sets the principal', function () {
    Idempotency::scopeUsing(fn ($request) => $request->header('X-User'));
    send($this, headers: withKey(['X-User' => 'alice']));
    send($this, headers: withKey(['X-User' => 'bob']))->assertHeaderMissing('Idempotent-Replayed');
    expect(TestCase::$count)->toBe(2);
});

test('FR-12: an exception releases the key', function () {
    send($this, headers: withKey(['X-Throw' => '1']))->assertStatus(500);
    send($this)->assertStatus(201)->assertHeaderMissing('Idempotent-Replayed');
    expect(TestCase::$count)->toBe(2);
});

test('FR-12: an exception releases the key also with save_server_errors', function () {
    config(['idempotency.save_server_errors' => true]);
    send($this, headers: withKey(['X-Throw' => '1']))->assertStatus(500);
    send($this)->assertStatus(201);
    expect(TestCase::$count)->toBe(2);
});

test('FR-12: a 500 releases the key', function () {
    send($this, headers: withKey(['X-Status' => '500']))->assertStatus(500);
    send($this)->assertStatus(201);
    expect(TestCase::$count)->toBe(2);
});

test('FR-12: save_server_errors saves a 500', function () {
    config(['idempotency.save_server_errors' => true]);
    send($this, headers: withKey(['X-Status' => '500']))->assertStatus(500);
    send($this)->assertStatus(500)->assertHeader('Idempotent-Replayed', 'true');
    expect(TestCase::$count)->toBe(1);
});

test('a PUT has no protection with the default methods', function () {
    send($this, method: 'PUT');
    send($this, method: 'PUT')->assertHeaderMissing('Idempotent-Replayed');
    expect(TestCase::$count)->toBe(2);
});

test('the methods option protects PUT', function () {
    config(['idempotency.methods' => ['POST', 'PUT']]);
    send($this, method: 'PUT');
    send($this, method: 'PUT')->assertHeader('Idempotent-Replayed', 'true');
});

test('the other options come from the config', function () {
    config([
        'idempotency.max_response_bytes' => 10,
        'idempotency.save_headers' => ['X-Request-Id'],
    ]);
    send($this);
    $retry = send($this);
    $retry->assertHeader('X-Request-Id', '1');
    expect($retry->getContent())->toBe('');
});

test('a multipart form with a file gets a replay, and another value gets 422', function () {
    $form = fn (string $qty) => $this->call('POST', '/orders', ['sku' => 'TBL-OAK-180', 'qty' => $qty], [], [
        'note' => UploadedFile::fake()->createWithContent('note.txt', 'Leave at the door.'),
    ], serverVars([
        'Idempotency-Key' => KEY,
        'Content-Type' => 'multipart/form-data; boundary=----FormBoundaryA1b2C3d4',
    ]));
    $first = $form('1');
    $first->assertStatus(201);
    expect($first->json('sku'))->toBe('TBL-OAK-180');
    $form('1')->assertHeader('Idempotent-Replayed', 'true');
    $form('2')->assertStatus(422);
    expect(TestCase::$count)->toBe(1);
});

test('the default onEvent writes a debug line to the Laravel log', function () {
    Log::spy();
    send($this);
    Log::shouldHaveReceived('debug')->with('[idempotency] claimed POST /orders', Mockery::type('array'));
    Log::shouldHaveReceived('debug')->with('[idempotency] saved POST /orders', Mockery::type('array'));
});

test('onEventUsing gets each event', function () {
    $events = [];
    Idempotency::onEventUsing(function (IdempotencyEvent $event) use (&$events) {
        $events[] = $event->type;
    });
    send($this);
    send($this);
    expect($events)->toBe(['claimed', 'saved', 'replayed']);
});
