<?php

declare(strict_types=1);

// RedisStore on the Redis of FW_IDEM_REDIS_URL (default redis://127.0.0.1:6379), with phpredis
// and with Predis. Each test uses its own random key prefix, and removes its keys at the end.

use Formwright\Idempotency\SavedResponse;
use Formwright\Idempotency\Store\RedisStore;
use Formwright\Idempotency\Tests\Stores\StoreHarness;

function redisUrl(): string
{
    return getenv('FW_IDEM_REDIS_URL') ?: 'redis://127.0.0.1:6379';
}

/**
 * @param  Closure(): object  $client  Makes a client.
 */
function redisHarness(Closure $client): StoreHarness
{
    $prefix = 'fw-idem-test:'.bin2hex(random_bytes(6)).':';

    return new StoreHarness(
        make: fn () => new RedisStore($client(), $prefix),
        advance: fn (int $ms) => usleep($ms * 1000),
        exact: false,
        shared: true,
        cleanup: function () use ($client, $prefix) {
            $redis = $client();
            foreach ($redis->keys($prefix.'*') as $key) {
                $redis->del($key);
            }
        },
    );
}

function phpredis(): Redis
{
    $parts = parse_url(redisUrl());
    $redis = new Redis();
    $redis->connect($parts['host'] ?? '127.0.0.1', $parts['port'] ?? 6379);

    return $redis;
}

function predis(): Predis\Client
{
    return new Predis\Client(redisUrl());
}

// phpredis is an extension. With no extension, the suite runs on Predis only.
if (extension_loaded('redis')) {
    describe('RedisStore with phpredis', function () {
        storeSuite(fn () => redisHarness(fn () => phpredis()));
    });
}

describe('RedisStore with Predis', function () {
    storeSuite(fn () => redisHarness(fn () => predis()));
});

describe('RedisStore', function () {
    beforeEach(function () {
        $this->prefix = 'fw-idem-test:'.bin2hex(random_bytes(6)).':';
        $this->redis = predis();
    });

    afterEach(function () {
        foreach ($this->redis->keys($this->prefix.'*') as $key) {
            $this->redis->del($key);
        }
    });

    test('a record is one key of JSON in the shared shape', function () {
        $store = new RedisStore($this->redis, $this->prefix);
        $key = suiteKey();
        $claim = $store->claim($key, str_repeat('a', 64), 60_000);

        $inFlight = json_decode((string) $this->redis->get($this->prefix.$key), true);
        expect($inFlight)->toBe([
            'v' => 1,
            'state' => 'in-flight',
            'fingerprint' => str_repeat('a', 64),
            'token' => $claim->token,
        ]);
        expect($this->redis->pttl($this->prefix.$key))->toBeGreaterThan(59_000)->toBeLessThanOrEqual(60_000);

        $store->complete($key, $claim->token, new SavedResponse(201, [['location', '/orders/41']], '{"id":41}'), 90_000);
        $raw = (string) $this->redis->get($this->prefix.$key);
        expect($raw)->toBe(
            '{"v":1,"state":"completed","fingerprint":"'.str_repeat('a', 64).'","token":"'.$claim->token.'",'
            .'"response":{"status":201,"headers":[["location","/orders/41"]],"body":"'.base64_encode('{"id":41}').'"}}',
        );
        expect($this->redis->pttl($this->prefix.$key))->toBeGreaterThan(89_000)->toBeLessThanOrEqual(90_000);
    });

    test('the default prefix is idempotency:', function () {
        $store = new RedisStore($this->redis);
        $key = 'fw-idem-test-'.bin2hex(random_bytes(6));
        $claim = $store->claim($key, 'fp', 60_000);
        expect($this->redis->exists('idempotency:'.$key))->toBe(1);
        $store->release($key, $claim->token);
        expect($this->redis->exists('idempotency:'.$key))->toBe(0);
    });

    test('fromUrl makes a store on a URL', function () {
        $store = RedisStore::fromUrl(redisUrl(), $this->prefix);
        $key = suiteKey();
        expect($store->claim($key, 'fp', 60_000)->outcome)->toBe('claimed');
        expect($this->redis->exists($this->prefix.$key))->toBe(1);
    });

    test('a function that gives the client runs at the first command only', function () {
        $calls = 0;
        $store = new RedisStore(function () use (&$calls) {
            $calls++;

            return $this->redis;
        }, $this->prefix);
        expect($calls)->toBe(0);
        $key = suiteKey();
        $claim = $store->claim($key, 'fp', 60_000);
        $store->release($key, $claim->token);
        expect($calls)->toBe(1);
    });

    test('fromUrl connects at the first command, so a request with no key does not connect', function () {
        $store = RedisStore::fromUrl('redis://127.0.0.1:1', $this->prefix);
        expect(fn () => $store->claim(suiteKey(), 'fp', 60_000))->toThrow(Exception::class);
    });

    test('a function that gives another object is an error at the first command', function () {
        $store = new RedisStore(fn () => new stdClass(), $this->prefix);
        expect(fn () => $store->claim(suiteKey(), 'fp', 60_000))->toThrow(InvalidArgumentException::class);
    });

    test('a record that another language wrote is read', function () {
        $key = suiteKey();
        $this->redis->set($this->prefix.$key, json_encode([
            'v' => 1,
            'state' => 'completed',
            'fingerprint' => 'fp',
            'token' => 't',
            'response' => ['status' => 200, 'headers' => [['etag', '"1"']], 'body' => base64_encode('ok')],
        ]));
        $claim = (new RedisStore($this->redis, $this->prefix))->claim($key, 'fp', 60_000);
        expect($claim->outcome)->toBe('completed');
        expect($claim->response)->toEqual(new SavedResponse(200, [['etag', '"1"']], 'ok'));
    });
});
