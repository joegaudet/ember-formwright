<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Laravel\Conformance;

use Formwright\Idempotency\Conformance\ConformanceHandler;
use Formwright\Idempotency\Conformance\Counter;
use Formwright\Idempotency\Laravel\Idempotency;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\ServiceProvider;
use PDO;
use RuntimeException;

use function Formwright\Idempotency\Conformance\profileOptions;
use function Formwright\Idempotency\Conformance\varFolder;

/**
 * The conformance app on Laravel (FR-10 of the Idempotency Protocol): the `idempotent`
 * middleware in front of each route, with the options of FW_IDEM_PROFILE and the store of
 * FW_IDEM_STORE (`sqlite`, `redis` or `postgres`).
 */
final class ConformanceServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $config = $this->app['config'];
        $var = varFolder(dirname(__DIR__).'/conformance');
        $config->set('logging.default', 'null');

        $store = getenv('FW_IDEM_STORE') ?: 'sqlite';
        match ($store) {
            'sqlite' => $config->set('database.connections.idempotency', [
                'driver' => 'sqlite',
                'database' => "{$var}/store.sqlite",
                'prefix' => '',
                'foreign_key_constraints' => false,
                'busy_timeout' => 30_000,
                'journal_mode' => 'wal',
                'synchronous' => 'normal',
                // Each `php -S` worker keeps its connection, as a PHP-FPM worker can.
                'options' => [PDO::ATTR_PERSISTENT => true],
            ]),
            'postgres' => $config->set('database.connections.idempotency', [
                'driver' => 'pgsql',
                'url' => self::required('FW_IDEM_POSTGRES_URL'),
                'options' => [PDO::ATTR_PERSISTENT => true],
            ]),
            'redis' => $config->set('database.redis.idempotency', [
                'url' => self::required('FW_IDEM_REDIS_URL'),
                'prefix' => '',
                'persistent' => true,
            ]),
            default => throw new RuntimeException("FW_IDEM_STORE must be sqlite, redis or postgres, not {$store}"),
        };
        $config->set('database.redis.options.prefix', '');
        $config->set('idempotency', [
            ...$config->get('idempotency'),
            'store' => $store === 'redis' ? 'redis' : 'database',
            'connection' => 'idempotency',
            'redis_connection' => 'idempotency',
            // A prefix of this app only, because other apps can share the Redis.
            'prefix' => 'idempotency:php-laravel:',
            ...profileOptions(),
        ]);

        Idempotency::scopeUsing(fn (Request $request) => $request->header('X-User'));
        Idempotency::onEventUsing(fn () => null);
    }

    public function boot(): void
    {
        $handler = new ConformanceHandler(new Counter(varFolder(dirname(__DIR__).'/conformance').'/counts.sqlite'));
        Route::middleware('idempotent')->group(function () use ($handler) {
            Route::get('/_conformance/health', fn () => $handler->health());
            Route::get('/_conformance/count', fn (Request $request) => $handler->count($request));
            Route::any('/{path}', fn (Request $request) => $handler->handle($request))->where('path', '.*');
        });
    }

    private static function required(string $name): string
    {
        $value = getenv($name);
        if ($value === false || $value === '') {
            throw new RuntimeException("{$name} is not set");
        }

        return $value;
    }
}
