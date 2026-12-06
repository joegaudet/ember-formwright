<?php

declare(strict_types=1);

// PdoStore on SQLite (a file, so that forked processes share it), and on Postgres and MySQL
// when FW_IDEM_POSTGRES_URL or FW_IDEM_MYSQL_URL is set.

use Formwright\Idempotency\SavedResponse;
use Formwright\Idempotency\Store\PdoStore;
use Formwright\Idempotency\Tests\Stores\StoreHarness;

/**
 * A PDO from a URL of the form `postgres://user:password@host:port/database`.
 */
function pdoFromUrl(string $url): PDO
{
    $parts = parse_url($url);
    $scheme = $parts['scheme'] ?? '';
    $database = ltrim($parts['path'] ?? '', '/');
    $driver = match ($scheme) {
        'postgres', 'postgresql', 'pgsql' => 'pgsql',
        'mysql', 'mariadb' => 'mysql',
        default => throw new InvalidArgumentException("No PDO driver for {$scheme}"),
    };
    $port = $parts['port'] ?? ($driver === 'pgsql' ? 5432 : 3306);
    $dsn = "{$driver}:host={$parts['host']};port={$port};dbname={$database}";

    return new PDO($dsn, urldecode($parts['user'] ?? ''), urldecode($parts['pass'] ?? ''), [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
    ]);
}

function sqlitePdo(string $file): PDO
{
    $pdo = new PDO('sqlite:'.$file, options: [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_TIMEOUT => 30]);
    $pdo->exec('PRAGMA journal_mode = WAL');

    return $pdo;
}

/**
 * @param  Closure(): PDO  $connect
 */
function pdoHarness(Closure $connect, string $table): StoreHarness
{
    $now = 1_000_000;
    $clock = function () use (&$now) {
        return $now;
    };
    (new PdoStore($connect(), $table))->createTable();

    return new StoreHarness(
        make: fn () => new PdoStore($connect(), $table, $clock),
        advance: function (int $ms) use (&$now) {
            $now += $ms;
        },
        exact: true,
        shared: true,
        cleanup: fn () => $connect()->exec("DROP TABLE IF EXISTS {$table}"),
    );
}

describe('PdoStore on SQLite', function () {
    storeSuite(function () {
        $file = sys_get_temp_dir().'/fw-idem-'.bin2hex(random_bytes(6)).'.sqlite';
        $harness = pdoHarness(fn () => sqlitePdo($file), 'idempotency_records');

        return new StoreHarness(
            make: $harness->make,
            advance: $harness->advance,
            exact: true,
            shared: true,
            cleanup: function () use ($file) {
                foreach ([$file, "{$file}-wal", "{$file}-shm"] as $path) {
                    if (file_exists($path)) {
                        unlink($path);
                    }
                }
            },
        );
    });
});

// The suite runs on each server whose URL is set. With no URL, the suite has no such tests.
foreach (['Postgres' => 'FW_IDEM_POSTGRES_URL', 'MySQL' => 'FW_IDEM_MYSQL_URL'] as $server => $variable) {
    $url = getenv($variable);
    if ($url === false || $url === '') {
        continue;
    }
    describe("PdoStore on {$server}", function () use ($url) {
        storeSuite(fn () => pdoHarness(
            fn () => pdoFromUrl($url),
            'idempotency_records_'.bin2hex(random_bytes(4)),
        ));
    });
}

describe('PdoStore', function () {
    beforeEach(function () {
        $this->pdo = new PDO('sqlite::memory:', options: [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    });

    test('the table has the columns of the plan', function () {
        (new PdoStore($this->pdo))->createTable();
        $columns = $this->pdo->query('PRAGMA table_info(idempotency_records)')->fetchAll(PDO::FETCH_ASSOC);
        expect(array_map(fn ($c) => [$c['name'], $c['type'], (int) $c['notnull'], (int) $c['pk']], $columns))->toBe([
            ['store_key', 'CHAR(64)', 1, 1],
            ['fingerprint', 'CHAR(64)', 1, 0],
            ['state', 'VARCHAR(16)', 1, 0],
            ['token', 'VARCHAR(64)', 1, 0],
            ['status', 'INTEGER', 0, 0],
            ['headers', 'TEXT', 1, 0],
            ['body', 'BLOB', 0, 0],
            ['expires_at', 'BIGINT', 1, 0],
        ]);
    });

    test('createTable can run two times', function () {
        $store = new PdoStore($this->pdo);
        $store->createTable();
        $store->createTable();
        expect($store->claim(suiteKey(), 'fp', 1000)->outcome)->toBe('claimed');
    });

    test('a completed row keeps the response, and expires_at is the record expiry in epoch ms', function () {
        $store = new PdoStore($this->pdo, now: fn () => 5_000);
        $store->createTable();
        $claim = $store->claim('k', 'fp', 1_000);
        $row = $this->pdo->query("SELECT state, token, expires_at, headers FROM idempotency_records WHERE store_key = 'k'")->fetch(PDO::FETCH_ASSOC);
        expect($row)->toEqual(['state' => 'in-flight', 'token' => $claim->token, 'expires_at' => 6_000, 'headers' => '[]']);

        $store->complete('k', $claim->token, new SavedResponse(201, [['location', '/orders/41']], 'ok'), 9_000);
        $row = $this->pdo->query("SELECT state, status, headers, body, expires_at FROM idempotency_records WHERE store_key = 'k'")->fetch(PDO::FETCH_ASSOC);
        expect($row)->toEqual([
            'state' => 'completed',
            'status' => 201,
            'headers' => '[["location","/orders/41"]]',
            'body' => 'ok',
            'expires_at' => 14_000,
        ]);
    });

    test('prune removes the expired rows', function () {
        $now = 0;
        $store = new PdoStore($this->pdo, now: function () use (&$now) {
            return $now;
        });
        $store->createTable();
        $store->claim('a', 'fp', 1_000);
        $store->claim('b', 'fp', 5_000);
        $now = 2_000;
        expect($store->prune())->toBe(1);
        expect((int) $this->pdo->query('SELECT COUNT(*) FROM idempotency_records')->fetchColumn())->toBe(1);
    });

    test('the PDO can come from a function, for a lazy connection', function () {
        $calls = 0;
        $store = new PdoStore(function () use (&$calls) {
            $calls++;

            return $this->pdo;
        });
        expect($calls)->toBe(0);
        $store->createTable();
        $store->claim('k', 'fp', 1_000);
        expect($calls)->toBe(1);
    });

    test('a table name must be a plain identifier', function () {
        new PdoStore($this->pdo, 'records; DROP TABLE users');
    })->throws(InvalidArgumentException::class);
});
