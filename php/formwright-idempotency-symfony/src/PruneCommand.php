<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony;

use Formwright\Idempotency\Store\IdempotencyStore;
use Formwright\Idempotency\Store\PdoStore;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Input\InputInterface;
use Symfony\Component\Console\Output\OutputInterface;

/**
 * Deletes the expired rows of the doctrine store. Run it from cron or the Scheduler, for
 * example each hour.
 */
#[AsCommand(name: 'idempotency:prune', description: 'Delete the expired rows of the idempotency doctrine store')]
final class PruneCommand extends Command
{
    public function __construct(private readonly IdempotencyStore $store)
    {
        parent::__construct();
    }

    protected function execute(InputInterface $input, OutputInterface $output): int
    {
        if (! $this->store instanceof PdoStore) {
            $output->writeln('The idempotency store has no rows to prune.');

            return Command::SUCCESS;
        }
        $output->writeln("Deleted {$this->store->prune()} expired idempotency record(s).");

        return Command::SUCCESS;
    }
}
