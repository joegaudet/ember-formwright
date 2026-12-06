<?php

declare(strict_types=1);

// The store suite: the same cases for each store (FR-8 of the protocol, FR-14 of the plan).
// A store test file calls storeSuite() inside its describe() with a harness factory.

use Formwright\Idempotency\SavedResponse;
use Formwright\Idempotency\Store\IdempotencyStore;
use Formwright\Idempotency\Tests\Stores\StoreHarness;

/** The lock timeout and the ttl of the suite, in milliseconds. A store with a real clock sleeps. */
const SUITE_LOCK = 300;
const SUITE_TTL = 300;

function suiteResponse(): SavedResponse
{
    return new SavedResponse(
        201,
        [['location', '/orders/41'], ['link', '<a>; rel="one"'], ['link', '<b>; rel="two"']],
        "{\"id\":41}\x00\xff\xfe binary",
    );
}

function suiteKey(): string
{
    return hash('sha256', random_bytes(16));
}

/**
 * Registers the store suite in the current describe().
 *
 * @param  Closure(): StoreHarness  $harness  Makes the harness of one test.
 */
function storeSuite(Closure $harness): void
{
    beforeEach(function () use ($harness) {
        $this->harness = $harness();
        $this->store = $this->harness->store();
        $this->key = suiteKey();
    });

    afterEach(function () {
        if (isset($this->harness) && $this->harness->cleanup !== null) {
            ($this->harness->cleanup)();
        }
    });

    test('the first claim wins, a second claim sees the record in flight', function () {
        /** @var IdempotencyStore $store */
        $store = $this->store;
        $first = $store->claim($this->key, 'fp', 60_000);
        expect($first->outcome)->toBe('claimed');
        expect($first->token)->toBeString()->not->toBe('');

        $second = $store->claim($this->key, 'other', 60_000);
        expect($second->outcome)->toBe('in-flight');
        expect($second->fingerprint)->toBe('fp');
        expect($second->token)->toBeNull();
    });

    test('a completed record gives its response and its fingerprint', function () {
        $store = $this->store;
        $claim = $store->claim($this->key, 'fp', 60_000);
        $store->complete($this->key, $claim->token, suiteResponse(), 60_000);

        $again = $store->claim($this->key, 'other', 60_000);
        expect($again->outcome)->toBe('completed');
        expect($again->fingerprint)->toBe('fp');
        expect($again->response)->toEqual(suiteResponse());
    });

    test('a release lets the next request claim the key', function () {
        $store = $this->store;
        $claim = $store->claim($this->key, 'fp', 60_000);
        $store->release($this->key, $claim->token);
        expect($store->claim($this->key, 'fp', 60_000)->outcome)->toBe('claimed');
    });

    test('a release of a completed record changes nothing', function () {
        $store = $this->store;
        $claim = $store->claim($this->key, 'fp', 60_000);
        $store->complete($this->key, $claim->token, suiteResponse(), 60_000);
        $store->release($this->key, $claim->token);
        expect($store->claim($this->key, 'fp', 60_000)->outcome)->toBe('completed');
    });

    test('a lock expires after the lock timeout', function () {
        $store = $this->store;
        $store->claim($this->key, 'fp', SUITE_LOCK);
        $this->harness->advance($this->harness->exact ? SUITE_LOCK : intdiv(SUITE_LOCK, 3));
        expect($store->claim($this->key, 'fp', SUITE_LOCK)->outcome)->toBe('in-flight');
        $this->harness->advance($this->harness->exact ? 1 : SUITE_LOCK);
        expect($store->claim($this->key, 'fp', SUITE_LOCK)->outcome)->toBe('claimed');
    });

    test('a record expires after the ttl', function () {
        $store = $this->store;
        $claim = $store->claim($this->key, 'fp', 60_000);
        $store->complete($this->key, $claim->token, suiteResponse(), SUITE_TTL);
        $this->harness->advance($this->harness->exact ? SUITE_TTL : intdiv(SUITE_TTL, 3));
        expect($store->claim($this->key, 'fp', 60_000)->outcome)->toBe('completed');
        $this->harness->advance($this->harness->exact ? 1 : SUITE_TTL);
        expect($store->claim($this->key, 'fp', 60_000)->outcome)->toBe('claimed');
    });

    test('an old token cannot complete or release a newer claim', function () {
        $store = $this->store;
        $old = $store->claim($this->key, 'old', SUITE_LOCK);
        $this->harness->advance(SUITE_LOCK + ($this->harness->exact ? 1 : intdiv(SUITE_LOCK, 2)));
        $newer = $store->claim($this->key, 'new', 60_000);
        expect($newer->outcome)->toBe('claimed');
        expect($newer->token)->not->toBe($old->token);

        $store->complete($this->key, $old->token, suiteResponse(), 60_000);
        $store->release($this->key, $old->token);
        $now = $store->claim($this->key, 'any', 60_000);
        expect($now->outcome)->toBe('in-flight');
        expect($now->fingerprint)->toBe('new');
    });

    test('a wrong token cannot complete a record', function () {
        $store = $this->store;
        $store->claim($this->key, 'fp', 60_000);
        $store->complete($this->key, 'not-the-token', suiteResponse(), 60_000);
        expect($store->claim($this->key, 'fp', 60_000)->outcome)->toBe('in-flight');
    });

    test('a record keeps an empty body and no headers', function () {
        $store = $this->store;
        $claim = $store->claim($this->key, 'fp', 60_000);
        $store->complete($this->key, $claim->token, new SavedResponse(204, [], ''), 60_000);
        expect($store->claim($this->key, 'fp', 60_000)->response)->toEqual(new SavedResponse(204, [], ''));
    });

    test('50 concurrent claims of one key give exactly one claimed', function () {
        /** @var StoreHarness $harness */
        $harness = $this->harness;
        $outcomes = $harness->shared
            ? concurrentClaims($harness, $this->key, 50)
            : array_map(fn () => $this->store->claim($this->key, 'fp', 60_000)->outcome, range(1, 50));

        $counts = array_count_values($outcomes);
        ksort($counts);
        expect($counts)->toBe(['claimed' => 1, 'in-flight' => 49]);
    });
}

/**
 * Claims one key from many processes at the same time. Each process makes its own store, and
 * so its own connection.
 *
 * @return list<string> The outcome of each claim.
 */
function concurrentClaims(StoreHarness $harness, string $key, int $processes): array
{
    $folder = sys_get_temp_dir().'/fw-idem-'.bin2hex(random_bytes(6));
    mkdir($folder);
    $start = microtime(true) + 0.5;
    $children = [];
    for ($i = 0; $i < $processes; $i++) {
        $pid = pcntl_fork();
        if ($pid === -1) {
            throw new RuntimeException('fork failed');
        }
        if ($pid === 0) {
            $outcome = 'error';
            try {
                $store = $harness->store();
                while (microtime(true) < $start) {
                    usleep(200);
                }
                $outcome = $store->claim($key, 'fp', 60_000)->outcome;
            } catch (Throwable $error) {
                $outcome = 'error: '.$error->getMessage();
            }
            file_put_contents("{$folder}/{$i}", $outcome);
            // End the child with no shutdown code, so it does not close the connections of the parent.
            posix_kill(posix_getpid(), SIGKILL);
        }
        $children[] = $pid;
    }
    foreach ($children as $pid) {
        pcntl_waitpid($pid, $status);
    }
    $outcomes = [];
    foreach (glob("{$folder}/*") ?: [] as $file) {
        $outcomes[] = (string) file_get_contents($file);
        unlink($file);
    }
    rmdir($folder);

    return $outcomes;
}
