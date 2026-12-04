<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony;

use Doctrine\DBAL\Connection;
use Formwright\Idempotency\EngineOptions;
use Formwright\Idempotency\IdempotencyEngine;
use Formwright\Idempotency\Store\IdempotencyStore;
use Formwright\Idempotency\Store\PdoStore;
use LogicException;
use PDO;
use Psr\Log\LoggerInterface;

/**
 * The factories of the services of the bundle.
 *
 * @internal
 */
final class StoreFactory
{
    /**
     * The doctrine store: a PdoStore on the PDO of a Doctrine DBAL connection. The store gets
     * the PDO at its first query, so a request with no key does not connect.
     */
    public static function doctrine(Connection $connection, string $table): PdoStore
    {
        return new PdoStore(static function () use ($connection): PDO {
            $native = $connection->getNativeConnection();
            if (! $native instanceof PDO) {
                throw new LogicException('The doctrine store of formwright_idempotency needs a PDO driver (pdo_pgsql, pdo_mysql or pdo_sqlite), not '.get_debug_type($native).'.');
            }

            return $native;
        }, $table);
    }

    /**
     * The engine, with the options of the config.
     *
     * @param  array<string, mixed>  $options
     * @param  callable|null  $onEvent  The on_event service, or null for the default.
     */
    public static function engine(IdempotencyStore $store, array $options, ?LoggerInterface $logger, ?callable $onEvent): IdempotencyEngine
    {
        return new IdempotencyEngine(EngineOptions::fromArray($store, [...$options, 'on_event' => $onEvent], $logger));
    }
}
