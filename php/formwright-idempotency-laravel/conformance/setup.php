<?php

declare(strict_types=1);

// Makes the files of one run of the conformance app: no counts, and an empty store. On SQLite
// and Postgres, it runs the migration of the package again.

use Formwright\Idempotency\Conformance\Counter;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Redis;
use Illuminate\Support\Facades\Schema;

use function Formwright\Idempotency\Conformance\varFolder;

/** @var \Illuminate\Foundation\Application $app */
$app = require __DIR__.'/bootstrap.php';
$app->make(Kernel::class)->bootstrap();

$var = varFolder(__DIR__);
Counter::reset("{$var}/counts.sqlite");

$store = getenv('FW_IDEM_STORE') ?: 'sqlite';
if ($store === 'redis') {
    // Only the keys of this app: other apps can share the Redis.
    $redis = Redis::connection('idempotency');
    foreach ($redis->keys(config('idempotency.prefix').'*') as $key) {
        $redis->del($key);
    }
} else {
    if ($store === 'sqlite') {
        foreach (["{$var}/store.sqlite", "{$var}/store.sqlite-wal", "{$var}/store.sqlite-shm"] as $file) {
            if (file_exists($file)) {
                unlink($file);
            }
        }
        touch("{$var}/store.sqlite");
    }
    Schema::connection('idempotency')->dropIfExists('idempotency_records');
    $migration = require __DIR__.'/../database/migrations/2026_12_04_000000_create_idempotency_records_table.php';
    $migration->up();
}
