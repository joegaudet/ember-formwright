<?php

declare(strict_types=1);

// Makes the files of one run of the conformance app: no counts, an empty store and a warm
// container cache. On SQLite and Postgres, it runs the migration of the bundle again.

use Doctrine\DBAL\Connection;
use Formwright\Idempotency\Conformance\Counter;
use Formwright\Idempotency\Symfony\Conformance\ConformanceKernel;
use Predis\Client;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Component\Console\Input\ArrayInput;
use Symfony\Component\Console\Output\ConsoleOutput;
use Symfony\Component\Filesystem\Filesystem;

require __DIR__.'/../vendor/autoload.php';
require_once __DIR__.'/../../conformance/ConformanceHandler.php';

$var = ConformanceKernel::var();
Counter::reset("{$var}/counts.sqlite");
$files = new Filesystem();
$files->remove((new ConformanceKernel())->getCacheDir());

$store = ConformanceKernel::store();
if ($store === 'sqlite') {
    $files->remove(["{$var}/store.sqlite", "{$var}/store.sqlite-wal", "{$var}/store.sqlite-shm"]);
    $files->touch("{$var}/store.sqlite");
}

$kernel = new ConformanceKernel();
$kernel->boot();

if ($store === 'redis') {
    // Only the keys of this app: other apps can share the Redis.
    $redis = new Client((string) getenv('FW_IDEM_REDIS_URL'));
    foreach ($redis->keys('idempotency:php-symfony:*') as $key) {
        $redis->del($key);
    }
    exit(0);
}

/** @var Connection $connection */
$connection = $kernel->getContainer()->get('doctrine.dbal.default_connection');
if ($store === 'sqlite') {
    $connection->executeStatement('PRAGMA journal_mode = WAL');
} else {
    $connection->executeStatement('DROP TABLE IF EXISTS idempotency_records');
    $connection->executeStatement('DROP TABLE IF EXISTS doctrine_migration_versions');
}
$connection->close();

$console = new Application($kernel);
$console->setAutoExit(false);
exit($console->run(new ArrayInput(['command' => 'doctrine:migrations:migrate', '--no-interaction' => true]), new ConsoleOutput()));
