<?php

declare(strict_types=1);

use Formwright\Idempotency\SavedResponse;
use Formwright\Idempotency\Store\MemoryStore;
use Formwright\Idempotency\Tests\Stores\StoreHarness;

describe('MemoryStore', function () {
    storeSuite(function () {
        $now = 1_000_000;
        $store = new MemoryStore(now: function () use (&$now) {
            return $now;
        });

        return new StoreHarness(
            make: fn () => $store,
            advance: function (int $ms) use (&$now) {
                $now += $ms;
            },
            exact: true,
            shared: false,
        );
    });

    test('the store drops expired records', function () {
        $now = 1_000_000;
        $store = new MemoryStore(now: function () use (&$now) {
            return $now;
        });
        for ($i = 0; $i < 10; $i++) {
            $store->claim("k{$i}", 'fp', 1_000);
        }
        expect($store->size())->toBe(10);
        $now += 60_000;
        $store->claim('fresh', 'fp', 1_000);
        expect($store->size())->toBe(1);
    });

    test('the clock is Unix time in milliseconds by default', function () {
        $store = new MemoryStore();
        $claim = $store->claim('k', 'fp', 60_000);
        $store->complete('k', $claim->token, new SavedResponse(201, [], ''), 60_000);
        expect($store->claim('k', 'fp', 60_000)->outcome)->toBe('completed');
    });
});
