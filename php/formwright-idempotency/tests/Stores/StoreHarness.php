<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Tests\Stores;

use Closure;
use Formwright\Idempotency\Store\IdempotencyStore;

/**
 * One store under the shared store suite: a way to make the store, and a clock.
 */
final class StoreHarness
{
    /**
     * @param  Closure(): IdempotencyStore  $make  Makes a store on the same data. A forked
     *                                             process calls it for its own connection.
     * @param  Closure(int): void  $advance  Moves the clock of the store by some milliseconds.
     * @param  bool  $exact  The clock is fake, so a test can stop at the exact expiry time.
     * @param  bool  $shared  Two processes share the data, so the concurrent test forks.
     * @param  Closure(): void|null  $cleanup  Removes the data of the test.
     */
    public function __construct(
        public readonly Closure $make,
        public readonly Closure $advance,
        public readonly bool $exact,
        public readonly bool $shared,
        public readonly ?Closure $cleanup = null,
    ) {
    }

    public function store(): IdempotencyStore
    {
        return ($this->make)();
    }

    public function advance(int $ms): void
    {
        ($this->advance)($ms);
    }
}
