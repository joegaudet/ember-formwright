<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Migrations;

use Doctrine\DBAL\Platforms\AbstractMySQLPlatform;
use Doctrine\DBAL\Platforms\PostgreSQLPlatform;
use Doctrine\DBAL\Platforms\SQLitePlatform;
use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;
use Formwright\Idempotency\Store\PdoStore;
use LogicException;

/**
 * The table of the doctrine store: idempotency_records, with the SQL of PdoStore::schema() for
 * Postgres, MySQL and SQLite. The bundle adds this folder to the migrations_paths of
 * DoctrineMigrationsBundle. With another `table` in the config, copy this migration into the
 * app and change the name.
 */
final class Version20261204000000 extends AbstractMigration
{
    public const TABLE = 'idempotency_records';

    public function getDescription(): string
    {
        return 'Create the idempotency_records table of formwright/idempotency-symfony';
    }

    public function up(Schema $schema): void
    {
        foreach (PdoStore::schema($this->driver(), self::TABLE) as $sql) {
            $this->addSql($sql);
        }
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE '.self::TABLE);
    }

    /** The PdoStore name of the database platform. */
    private function driver(): string
    {
        return match (true) {
            $this->platform instanceof PostgreSQLPlatform => 'pgsql',
            $this->platform instanceof AbstractMySQLPlatform => 'mysql',
            $this->platform instanceof SQLitePlatform => 'sqlite',
            default => throw new LogicException('The doctrine store supports Postgres, MySQL and SQLite, not '.$this->platform::class.'.'),
        };
    }
}
