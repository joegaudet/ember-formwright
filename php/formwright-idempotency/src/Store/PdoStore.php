<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Store;

use Closure;
use Formwright\Idempotency\SavedResponse;
use InvalidArgumentException;
use PDO;
use PDOStatement;
use RuntimeException;

/**
 * A store in a SQL table, through PDO: Postgres, MySQL (or MariaDB) and SQLite. The Laravel
 * package and the Symfony bundle give it the PDO of the framework connection.
 *
 * The table, `idempotency_records`:
 *
 * | Column      | Type                          | Meaning                                         |
 * | ----------- | ----------------------------- | ----------------------------------------------- |
 * | store_key   | char(64), primary key         | The store key.                                  |
 * | fingerprint | char(64)                      | The fingerprint of the request.                 |
 * | state       | varchar(16)                   | `in-flight` or `completed`.                     |
 * | token       | varchar(64)                   | The token of the claim.                         |
 * | status      | int, null                     | The saved status.                               |
 * | headers     | text                          | JSON: a list of [name, value].                  |
 * | body        | bytea / longblob / blob, null | The saved body.                                 |
 * | expires_at  | bigint                        | Epoch ms: the lock expiry, then the record one. |
 *
 * A claim is one atomic upsert that replaces only an expired row, then a read of the row. The
 * claim owns the row when the row has its token. On Postgres and SQLite 3.35 or later, the upsert
 * returns the token of a new row, so a new key needs no read. On Postgres, each statement is one
 * round trip: the store does not prepare it on the server first.
 */
final class PdoStore implements IdempotencyStore
{
    /** The default table name. */
    public const TABLE = 'idempotency_records';

    private const CLAIM_ATTEMPTS = 5;

    private ?PDO $connection = null;

    private ?string $driver = null;

    private readonly Closure $now;

    /**
     * @param  PDO|(Closure(): PDO)  $pdo  The connection, or a function that gives it on the first
     *                                    call. Set PDO::ERRMODE_EXCEPTION. On SQLite, set a busy
     *                                    timeout (PDO::ATTR_TIMEOUT) for concurrent requests.
     * @param  string  $table  The table name.
     * @param  (Closure(): int)|null  $now  The clock, in milliseconds. Tests pass a fake one. The
     *                                      default is Unix time.
     */
    public function __construct(
        private readonly PDO|Closure $pdo,
        private readonly string $table = self::TABLE,
        ?Closure $now = null,
    ) {
        if (preg_match('/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/D', $table) !== 1) {
            throw new InvalidArgumentException("The table name {$table} is not a plain identifier.");
        }
        $this->now = $now ?? Clock::now(...);
    }

    /**
     * The statements that make the table, for the driver of the connection. The Laravel and
     * Doctrine migrations make the same table.
     *
     * @param  'pgsql'|'mysql'|'sqlite'  $driver
     * @return list<string>
     */
    public static function schema(string $driver, string $table = self::TABLE): array
    {
        $index = str_replace('.', '_', $table).'_expires_at_index';

        return match ($driver) {
            'pgsql' => [
                "CREATE TABLE IF NOT EXISTS {$table} (store_key CHAR(64) PRIMARY KEY, fingerprint CHAR(64) NOT NULL, "
                .'state VARCHAR(16) NOT NULL, token VARCHAR(64) NOT NULL, status INTEGER NULL, headers TEXT NOT NULL, '
                .'body BYTEA NULL, expires_at BIGINT NOT NULL)',
                "CREATE INDEX IF NOT EXISTS {$index} ON {$table} (expires_at)",
            ],
            'mysql' => [
                "CREATE TABLE IF NOT EXISTS {$table} (store_key CHAR(64) NOT NULL PRIMARY KEY, fingerprint CHAR(64) NOT NULL, "
                .'state VARCHAR(16) NOT NULL, token VARCHAR(64) NOT NULL, status INT NULL, headers TEXT NOT NULL, '
                ."body LONGBLOB NULL, expires_at BIGINT NOT NULL, INDEX {$index} (expires_at))",
            ],
            'sqlite' => [
                "CREATE TABLE IF NOT EXISTS {$table} (store_key CHAR(64) NOT NULL PRIMARY KEY, fingerprint CHAR(64) NOT NULL, "
                .'state VARCHAR(16) NOT NULL, token VARCHAR(64) NOT NULL, status INTEGER NULL, headers TEXT NOT NULL, '
                .'body BLOB NULL, expires_at BIGINT NOT NULL)',
                "CREATE INDEX IF NOT EXISTS {$index} ON {$table} (expires_at)",
            ],
            default => throw new InvalidArgumentException("PdoStore does not support the PDO driver {$driver}."),
        };
    }

    /** Makes the table when it does not exist. Use a migration in an app with one. */
    public function createTable(): void
    {
        foreach (self::schema($this->driver(), $this->table) as $statement) {
            $this->connection()->exec($statement);
        }
    }

    /**
     * Deletes the expired rows. Run it on a schedule: a claim replaces an expired row of its own
     * key, but no call removes the rows of keys that no request uses again.
     *
     * @return int The number of deleted rows.
     */
    public function prune(): int
    {
        $statement = $this->connection()->prepare("DELETE FROM {$this->table} WHERE expires_at < ?");
        $statement->execute([($this->now)()]);

        return $statement->rowCount();
    }

    public function claim(string $storeKey, string $fingerprint, int $lockTimeout): Claim
    {
        $returning = $this->hasReturning();
        $upsert = $this->prepare($this->upsertSql().($returning ? ' RETURNING token' : ''));
        $select = null;
        for ($attempt = 0; $attempt < self::CLAIM_ATTEMPTS; $attempt++) {
            $now = ($this->now)();
            $token = Clock::token();
            $upsert->execute($this->upsertParameters($storeKey, $fingerprint, $token, $now + $lockTimeout, $now));
            if ($returning) {
                // A row comes back only when the upsert wrote it: a new or an expired key.
                $written = $upsert->fetchColumn();
                $upsert->closeCursor();
                if ($written === $token) {
                    return Claim::claimed($token);
                }
            }
            $select ??= $this->prepare(
                "SELECT fingerprint, state, token, status, headers, body FROM {$this->table} WHERE store_key = ?",
            );
            $select->execute([$storeKey]);
            $row = $select->fetch(PDO::FETCH_ASSOC);
            $select->closeCursor();
            if (! is_array($row)) {
                // The holder released the row between the two statements.
                continue;
            }
            if ($row['token'] === $token && $row['state'] === 'in-flight') {
                return Claim::claimed($token);
            }
            $print = rtrim((string) $row['fingerprint']);
            if ($row['state'] === 'completed') {
                return Claim::completed($print, new SavedResponse(
                    (int) $row['status'],
                    self::headers($row['headers']),
                    self::bytes($row['body']),
                ));
            }

            return Claim::inFlight($print);
        }
        throw new RuntimeException("Could not claim the row {$storeKey} of {$this->table}.");
    }

    public function complete(string $storeKey, string $token, SavedResponse $response, int $ttl): void
    {
        $statement = $this->prepare(
            "UPDATE {$this->table} SET state = 'completed', status = ?, headers = ?, body = ?, expires_at = ? "
            ."WHERE store_key = ? AND token = ? AND state = 'in-flight'",
        );
        $statement->bindValue(1, $response->status, PDO::PARAM_INT);
        $statement->bindValue(2, json_encode(
            $response->headers,
            JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR,
        ));
        $statement->bindValue(3, $response->body, PDO::PARAM_LOB);
        $statement->bindValue(4, ($this->now)() + $ttl, PDO::PARAM_INT);
        $statement->bindValue(5, $storeKey);
        $statement->bindValue(6, $token);
        $statement->execute();
    }

    public function release(string $storeKey, string $token): void
    {
        $this->prepare("DELETE FROM {$this->table} WHERE store_key = ? AND token = ? AND state = 'in-flight'")
            ->execute([$storeKey, $token]);
    }

    private function connection(): PDO
    {
        if ($this->connection === null) {
            $this->connection = $this->pdo instanceof PDO ? $this->pdo : ($this->pdo)();
        }

        return $this->connection;
    }

    private function driver(): string
    {
        return $this->driver ??= (string) $this->connection()->getAttribute(PDO::ATTR_DRIVER_NAME);
    }

    /** A statement of the store. On Postgres, it is not prepared on the server: one round trip. */
    private function prepare(string $sql): PDOStatement
    {
        if ($this->driver() !== 'pgsql') {
            return $this->connection()->prepare($sql);
        }
        $option = defined('Pdo\\Pgsql::ATTR_DISABLE_PREPARES')
            ? constant('Pdo\\Pgsql::ATTR_DISABLE_PREPARES')
            : constant('PDO::PGSQL_ATTR_DISABLE_PREPARES');

        return $this->connection()->prepare($sql, [$option => true]);
    }

    /** Postgres, and SQLite from 3.35, have INSERT … RETURNING. */
    private function hasReturning(): bool
    {
        return match ($this->driver()) {
            'pgsql' => true,
            'sqlite' => version_compare((string) $this->connection()->getAttribute(PDO::ATTR_SERVER_VERSION), '3.35.0', '>='),
            default => false,
        };
    }

    private function upsertSql(): string
    {
        $insert = "INSERT INTO {$this->table} (store_key, fingerprint, state, token, status, headers, body, expires_at) "
            ."VALUES (?, ?, 'in-flight', ?, NULL, '[]', NULL, ?) ";
        if ($this->driver() === 'mysql') {
            // MySQL has no WHERE on an upsert. Each column keeps its value unless the row expired,
            // and expires_at changes last, because a later assignment sees the earlier ones.
            $set = [];
            foreach (['fingerprint', 'state', 'token', 'status', 'headers', 'body', 'expires_at'] as $column) {
                $set[] = "{$column} = IF(expires_at < ?, VALUES({$column}), {$column})";
            }

            return $insert.'ON DUPLICATE KEY UPDATE '.implode(', ', $set);
        }

        // Postgres and SQLite: replace the row only when it expired.
        return $insert.'ON CONFLICT (store_key) DO UPDATE SET fingerprint = excluded.fingerprint, '
            .'state = excluded.state, token = excluded.token, status = NULL, headers = excluded.headers, '
            ."body = NULL, expires_at = excluded.expires_at WHERE {$this->table}.expires_at < ?";
    }

    /**
     * @return list<string|int>
     */
    private function upsertParameters(string $storeKey, string $fingerprint, string $token, int $expires, int $now): array
    {
        $values = [$storeKey, $fingerprint, $token, $expires];

        return $this->driver() === 'mysql'
            ? [...$values, ...array_fill(0, 7, $now)]
            : [...$values, $now];
    }

    /**
     * @return list<array{0: string, 1: string}>
     */
    private static function headers(mixed $json): array
    {
        $headers = [];
        foreach ((array) json_decode((string) $json, true) as $header) {
            $headers[] = [(string) $header[0], (string) $header[1]];
        }

        return $headers;
    }

    private static function bytes(mixed $body): string
    {
        if (is_resource($body)) {
            return (string) stream_get_contents($body);
        }

        return (string) $body;
    }
}
