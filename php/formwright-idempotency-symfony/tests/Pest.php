<?php

declare(strict_types=1);

use Formwright\Idempotency\Symfony\Tests\TestKernel;
use Symfony\Component\Filesystem\Filesystem;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

const KEY = '8e03978e-40d5-43e8-bc93-6894a57f9324';
const DOCS = 'https://ember-workbench.dev/formwright/guide/going-further/idempotency.md';

uses()->beforeEach(function () {
    TestKernel::$count = 0;
})->in(__DIR__);

register_shutdown_function(fn () => (new Filesystem())->remove(TestKernel::folder()));

/**
 * A booted app with the bundle.
 *
 * @param  array<string, mixed>  $config  The config of formwright_idempotency.
 */
function app(array $config = ['store' => 'memory'], ?string $database = null, bool $security = true): TestKernel
{
    $kernel = new TestKernel($config, $database, $security);
    $kernel->boot();

    return $kernel;
}

/** A service of the app, also a private one. */
function service(TestKernel $kernel, string $id): mixed
{
    return $kernel->getContainer()->get('test.service_container')->get($id);
}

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
 * Sends one request to the app, as the front controller does.
 *
 * @param  array<string, string>  $headers  The default is withKey().
 */
function send(TestKernel $kernel, string $body = '{"qty":1}', ?array $headers = null, string $uri = '/orders', string $method = 'POST'): Response
{
    $server = [];
    foreach ($headers ?? withKey() as $name => $value) {
        $name = strtoupper(str_replace('-', '_', $name));
        $server[in_array($name, ['CONTENT_TYPE', 'CONTENT_LENGTH'], true) ? $name : "HTTP_{$name}"] = $value;
    }
    $request = Request::create($uri, $method, server: $server, content: $body);
    $response = $kernel->handle($request);
    $kernel->terminate($request, $response);

    return $response;
}

/** The JSON body of a response. */
function json(Response $response): mixed
{
    return json_decode((string) $response->getContent(), true);
}
