<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Laravel;

use Formwright\Idempotency\EngineOptions;
use Formwright\Idempotency\HttpFoundation\HttpFoundationAdapter;
use Formwright\Idempotency\IdempotencyEngine;
use Formwright\Idempotency\IdempotencyEvent;
use Formwright\Idempotency\Store\IdempotencyStore;
use Formwright\Idempotency\Store\MemoryStore;
use Formwright\Idempotency\Store\PdoStore;
use Formwright\Idempotency\Store\RedisStore;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Support\ServiceProvider;
use InvalidArgumentException;

/**
 * Registers the `idempotent` middleware, the store of the config, the config file, the
 * migration and the `idempotency:prune` command.
 */
final class IdempotencyServiceProvider extends ServiceProvider
{
    /** The options of the config file that go to the engine. */
    private const ENGINE_OPTIONS = [
        'methods',
        'required',
        'ttl',
        'lock_timeout',
        'save_server_errors',
        'max_body_bytes',
        'max_response_bytes',
        'save_headers',
    ];

    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__.'/../config/idempotency.php', 'idempotency');

        $this->app->singleton(IdempotencyStore::class, fn (Application $app) => self::store($app));

        $this->app->singleton(IdempotencyEngine::class, function (Application $app) {
            $config = (array) $app['config']->get('idempotency');
            $default = IdempotencyEngine::defaultOnEvent($app->make('log'));

            return new IdempotencyEngine(EngineOptions::fromArray(
                $app->make(IdempotencyStore::class),
                [
                    ...array_intersect_key($config, array_flip(self::ENGINE_OPTIONS)),
                    'on_event' => fn (IdempotencyEvent $event) => (Idempotency::onEvent() ?? $default)($event),
                ],
            ));
        });

        $this->app->singleton(
            HttpFoundationAdapter::class,
            fn (Application $app) => new HttpFoundationAdapter($app->make(IdempotencyEngine::class)),
        );
    }

    public function boot(): void
    {
        $this->app['router']->aliasMiddleware('idempotent', Idempotent::class);

        // Run after each middleware of the priority list, so that the user of an auth middleware
        // is known for the scope.
        if ($this->app->bound(Kernel::class)) {
            $kernel = $this->app->make(Kernel::class);
            if (method_exists($kernel, 'appendToMiddlewarePriority')) {
                $kernel->appendToMiddlewarePriority(Idempotent::class);
            }
        }

        if ($this->app->runningInConsole()) {
            $this->publishes([
                __DIR__.'/../config/idempotency.php' => config_path('idempotency.php'),
            ], 'idempotency-config');
            $migration = '2026_12_04_000000_create_idempotency_records_table.php';
            $this->publishesMigrations([
                __DIR__.'/../database/migrations/'.$migration => database_path('migrations/'.$migration),
            ], 'idempotency-migrations');
            $this->commands([PruneCommand::class]);
        }
    }

    private static function store(Application $app): IdempotencyStore
    {
        $config = (array) $app['config']->get('idempotency');
        $store = (string) ($config['store'] ?? 'database');

        return match ($store) {
            'database' => new PdoStore(
                fn () => $app['db']->connection($config['connection'] ?? null)->getPdo(),
                (string) ($config['table'] ?? PdoStore::TABLE),
            ),
            // The store connects at its first command, so a request with no key does not connect.
            'redis' => new RedisStore(
                fn () => $app['redis']->connection($config['redis_connection'] ?? 'default')->client(),
                (string) ($config['prefix'] ?? RedisStore::PREFIX),
            ),
            'memory' => new MemoryStore(),
            default => class_exists($store) && is_subclass_of($store, IdempotencyStore::class)
                ? $app->make($store)
                : throw new InvalidArgumentException(
                    "The idempotency store {$store} is not database, redis, memory or the class name of a store.",
                ),
        };
    }
}
