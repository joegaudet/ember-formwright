<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Laravel\Tests;

use Formwright\Idempotency\Laravel\Idempotency;
use Formwright\Idempotency\Laravel\IdempotencyServiceProvider;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Orchestra\Testbench\TestCase as Testbench;
use RuntimeException;

/**
 * A Laravel app with the provider, a memory store, and the routes of the tests.
 */
abstract class TestCase extends Testbench
{
    /** The calls of each route handler. */
    public static int $count = 0;

    protected function setUp(): void
    {
        parent::setUp();
        self::$count = 0;
    }

    protected function tearDown(): void
    {
        Idempotency::scopeUsing(null);
        Idempotency::onEventUsing(null);
        parent::tearDown();
    }

    protected function getPackageProviders($app): array
    {
        return [IdempotencyServiceProvider::class];
    }

    protected function defineEnvironment($app): void
    {
        $app['config']->set('idempotency.store', 'memory');
        $app['config']->set('database.default', 'testing');
    }

    protected function defineRoutes($router): void
    {
        $handler = function (Request $request) {
            self::$count++;
            if ($request->header('X-Throw')) {
                throw new RuntimeException('boom');
            }

            return response()
                ->json(['id' => 40 + self::$count, 'echo' => $request->getContent(), 'sku' => $request->input('sku')], (int) ($request->header('X-Status') ?: 201))
                ->header('Location', '/orders/'.(40 + self::$count))
                ->header('X-Request-Id', (string) self::$count)
                ->cookie('session', (string) self::$count);
        };
        Route::post('/orders', $handler)->middleware('idempotent');
        Route::patch('/orders', $handler)->middleware('idempotent');
        Route::put('/orders', $handler)->middleware('idempotent');
        Route::post('/payments', $handler)->middleware('idempotent:required');
        Route::post('/optional', $handler)->middleware('idempotent:optional');
    }
}
