<?php

declare(strict_types=1);

// The service provider: the stores of the config, the publishable files and the prune command.

use Formwright\Idempotency\Store\IdempotencyStore;
use Formwright\Idempotency\Store\MemoryStore;
use Formwright\Idempotency\Store\PdoStore;
use Formwright\Idempotency\Store\RedisStore;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;

function runMigration(): void
{
    $migration = require __DIR__.'/../database/migrations/2026_12_04_000000_create_idempotency_records_table.php';
    $migration->up();
}

test('the config has the defaults of the protocol', function () {
    expect(config('idempotency'))->toMatchArray([
        'methods' => ['POST', 'PATCH'],
        'required' => false,
        'ttl' => 86_400_000,
        'lock_timeout' => 60_000,
        'save_server_errors' => false,
        'max_body_bytes' => 10_485_760,
        'max_response_bytes' => 1_048_576,
        'save_headers' => [],
        'table' => 'idempotency_records',
        'prefix' => 'idempotency:',
    ]);
});

test('the memory store', function () {
    expect(app(IdempotencyStore::class))->toBeInstanceOf(MemoryStore::class);
});

test('the database store uses the table of the migration on the Laravel connection', function () {
    config(['idempotency.store' => 'database']);
    runMigration();
    $store = app(IdempotencyStore::class);
    expect($store)->toBeInstanceOf(PdoStore::class);
    $claim = $store->claim(str_repeat('a', 64), 'fp', 60_000);
    expect($claim->outcome)->toBe('claimed');
    expect(DB::table('idempotency_records')->value('token'))->toBe($claim->token);
});

test('the migration makes the table of the plan', function () {
    runMigration();
    expect(Schema::getColumnListing('idempotency_records'))->toBe([
        'store_key', 'fingerprint', 'state', 'token', 'status', 'headers', 'body', 'expires_at',
    ]);
    $columns = collect(Schema::getColumns('idempotency_records'))->keyBy('name');
    expect($columns['status']['nullable'])->toBeTrue();
    expect($columns['body']['nullable'])->toBeTrue();
    expect($columns['headers']['nullable'])->toBeFalse();
    expect(collect(Schema::getIndexes('idempotency_records'))->firstWhere('primary', true)['columns'])->toBe(['store_key']);

    $migration = require __DIR__.'/../database/migrations/2026_12_04_000000_create_idempotency_records_table.php';
    $migration->down();
    expect(Schema::hasTable('idempotency_records'))->toBeFalse();
});

test('the redis store uses a Laravel Redis connection', function () {
    config([
        'database.redis.client' => 'predis',
        'database.redis.idempotency' => ['url' => getenv('FW_IDEM_REDIS_URL') ?: 'redis://127.0.0.1:6379'],
        'idempotency.store' => 'redis',
        'idempotency.redis_connection' => 'idempotency',
        'idempotency.prefix' => 'fw-idem-test:'.bin2hex(random_bytes(6)).':',
    ]);
    $store = app(IdempotencyStore::class);
    expect($store)->toBeInstanceOf(RedisStore::class);
    // The store connects at the first command, so a request with no key does not connect.
    expect(app('redis')->connections() ?? [])->toBe([]);
    $claim = $store->claim('k', 'fp', 60_000);
    expect($claim->outcome)->toBe('claimed');
    expect(array_keys(app('redis')->connections()))->toBe(['idempotency']);
    $store->release('k', $claim->token);
});

test('a class name is a store from the container', function () {
    config(['idempotency.store' => MemoryStore::class]);
    expect(app(IdempotencyStore::class))->toBeInstanceOf(MemoryStore::class);
});

test('an unknown store is an error', function () {
    config(['idempotency.store' => 'nothing']);
    app(IdempotencyStore::class);
})->throws(InvalidArgumentException::class);

test('vendor:publish copies the config and the migration', function () {
    $config = config_path('idempotency.php');
    File::delete($config);
    $this->artisan('vendor:publish', ['--tag' => 'idempotency-config'])->assertSuccessful();
    expect(File::exists($config))->toBeTrue();
    File::delete($config);

    $before = File::glob(database_path('migrations/*_create_idempotency_records_table.php'));
    $this->artisan('vendor:publish', ['--tag' => 'idempotency-migrations'])->assertSuccessful();
    $after = File::glob(database_path('migrations/*_create_idempotency_records_table.php'));
    expect(count($after))->toBe(count($before) + 1);
    File::delete(array_diff($after, $before));
});

test('idempotency:prune deletes the expired rows of the database store', function () {
    config(['idempotency.store' => 'database']);
    runMigration();
    DB::table('idempotency_records')->insert([
        ['store_key' => 'old', 'fingerprint' => 'fp', 'state' => 'completed', 'token' => 't', 'headers' => '[]', 'expires_at' => 1],
        ['store_key' => 'new', 'fingerprint' => 'fp', 'state' => 'completed', 'token' => 't', 'headers' => '[]', 'expires_at' => PHP_INT_MAX],
    ]);
    $this->artisan('idempotency:prune')->expectsOutput('Deleted 1 expired idempotency record(s).')->assertSuccessful();
    expect(DB::table('idempotency_records')->pluck('store_key')->all())->toBe(['new']);
});

test('idempotency:prune with another store does nothing', function () {
    $this->artisan('idempotency:prune')->expectsOutput('The idempotency store has no rows to prune.')->assertSuccessful();
});
