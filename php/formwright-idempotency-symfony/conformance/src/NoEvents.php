<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Conformance;

use Formwright\Idempotency\IdempotencyEvent;

/** The on_event of the conformance app: no log line for each request. */
final class NoEvents
{
    public function __invoke(IdempotencyEvent $event): void
    {
    }
}
