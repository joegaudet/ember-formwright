<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Tests\Support;

use Formwright\Idempotency\IdempotencyEvent;

/** An on_event service that keeps the events. */
final class EventList
{
    /** @var list<IdempotencyEvent> */
    public array $events = [];

    public function __invoke(IdempotencyEvent $event): void
    {
        $this->events[] = $event;
    }
}
