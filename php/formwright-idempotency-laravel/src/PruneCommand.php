<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Laravel;

use Formwright\Idempotency\Store\IdempotencyStore;
use Formwright\Idempotency\Store\PdoStore;
use Illuminate\Console\Command;

/**
 * Deletes the expired rows of the database store. Schedule it, for example each hour:
 *
 *     Schedule::command('idempotency:prune')->hourly();
 */
final class PruneCommand extends Command
{
    protected $signature = 'idempotency:prune';

    protected $description = 'Delete the expired rows of the idempotency database store';

    public function handle(IdempotencyStore $store): int
    {
        if (! $store instanceof PdoStore) {
            $this->info('The idempotency store has no rows to prune.');

            return self::SUCCESS;
        }
        $this->info("Deleted {$store->prune()} expired idempotency record(s).");

        return self::SUCCESS;
    }
}
