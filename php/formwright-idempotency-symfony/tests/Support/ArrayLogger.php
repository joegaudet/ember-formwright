<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Tests\Support;

use Psr\Log\AbstractLogger;
use Stringable;

/** Collects the log lines. */
final class ArrayLogger extends AbstractLogger
{
    /** @var list<array{string, string, array<mixed>}> */
    public array $lines = [];

    public function log($level, string|Stringable $message, array $context = []): void
    {
        $this->lines[] = [(string) $level, (string) $message, $context];
    }
}
