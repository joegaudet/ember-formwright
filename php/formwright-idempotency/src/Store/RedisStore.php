<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Store;

use Closure;
use Formwright\Idempotency\SavedResponse;
use InvalidArgumentException;
use Predis\Client as PredisClient;
use Predis\ClientInterface as PredisClientInterface;
use Redis;
use RuntimeException;

/**
 * A store in Redis, for apps with more than one process. It takes a phpredis `Redis` client or
 * a Predis client.
 *
 * Each record is one key, `<prefix><storeKey>`, with JSON of a fixed shape, so that two
 * languages can share a store:
 *
 *     {"v":1,"state":"in-flight","fingerprint":"<hex>","token":"<random>"}
 *     {"v":1,"state":"completed","fingerprint":"<hex>","token":"<random>",
 *      "response":{"status":201,"headers":[["location","/orders/41"]],"body":"<base64>"}}
 *
 * A claim is `SET key json NX PX lockTimeout`, else `GET`. `complete` and `release` are Lua
 * scripts that check the state and the token, then `SET … PX ttl` or `DEL`.
 */
final class RedisStore implements IdempotencyStore
{
    /** The default key prefix. */
    public const PREFIX = 'idempotency:';

    private const CLAIM_ATTEMPTS = 5;

    private const COMPLETE = <<<'LUA'
        local raw = redis.call('GET', KEYS[1])
        if not raw then return 0 end
        local ok, record = pcall(cjson.decode, raw)
        if not ok or record.state ~= 'in-flight' or record.token ~= ARGV[1] then return 0 end
        redis.call('SET', KEYS[1], '{"v":1,"state":"completed","fingerprint":' .. cjson.encode(record.fingerprint)
          .. ',"token":' .. cjson.encode(record.token) .. ',"response":' .. ARGV[2] .. '}', 'PX', ARGV[3])
        return 1
        LUA;

    private const RELEASE = <<<'LUA'
        local raw = redis.call('GET', KEYS[1])
        if not raw then return 0 end
        local ok, record = pcall(cjson.decode, raw)
        if not ok or record.state ~= 'in-flight' or record.token ~= ARGV[1] then return 0 end
        redis.call('DEL', KEYS[1])
        return 1
        LUA;

    /** The client, after the first command. */
    private ?object $connected = null;

    /**
     * @param  Redis|PredisClientInterface|(Closure(): (Redis|PredisClientInterface))  $client  A
     *                                                                                     phpredis client or a Predis client, or a function that gives one at the first command. Give
     *                                                                                     a client with no serializer.
     * @param  string  $prefix  The prefix of each key.
     */
    public function __construct(
        private readonly object $client,
        private readonly string $prefix = self::PREFIX,
    ) {
        if (! $client instanceof Closure) {
            $this->connected = self::checked($client);
        }
    }

    /**
     * A store on a URL such as `redis://127.0.0.1:6379/0`. It uses phpredis when the extension
     * is loaded, else Predis. It connects at the first command, so a request with no key does
     * not connect.
     */
    public static function fromUrl(string $url, string $prefix = self::PREFIX): self
    {
        if (extension_loaded('redis')) {
            $parts = parse_url($url);
            if ($parts === false || ! isset($parts['host'])) {
                throw new InvalidArgumentException("Not a Redis URL: {$url}");
            }

            return new self(static function () use ($parts): Redis {
                $redis = new Redis();
                $tls = ($parts['scheme'] ?? 'redis') === 'rediss';
                $redis->connect(($tls ? 'tls://' : '').$parts['host'], $parts['port'] ?? 6379);
                if (isset($parts['pass'])) {
                    $redis->auth(isset($parts['user']) && $parts['user'] !== ''
                        ? [urldecode($parts['user']), urldecode($parts['pass'])]
                        : urldecode($parts['pass']));
                }
                $database = (int) ltrim($parts['path'] ?? '', '/');
                if ($database > 0) {
                    $redis->select($database);
                }

                return $redis;
            }, $prefix);
        }
        if (class_exists(PredisClient::class)) {
            // Predis connects at the first command.
            return new self(new PredisClient($url), $prefix);
        }
        throw new RuntimeException('RedisStore needs the redis extension or predis/predis.');
    }

    public function claim(string $storeKey, string $fingerprint, int $lockTimeout): Claim
    {
        $key = $this->prefix.$storeKey;
        for ($attempt = 0; $attempt < self::CLAIM_ATTEMPTS; $attempt++) {
            $token = Clock::token();
            $record = self::json(['v' => 1, 'state' => 'in-flight', 'fingerprint' => $fingerprint, 'token' => $token]);
            if ($this->setIfAbsent($key, $record, max(1, $lockTimeout))) {
                return Claim::claimed($token);
            }
            $raw = $this->client()->get($key);
            if (! is_string($raw)) {
                // The record expired or was released between the two calls.
                continue;
            }
            $data = json_decode($raw, true);
            if (! is_array($data) || ! isset($data['state'], $data['fingerprint'])) {
                throw new RuntimeException("The Redis key {$key} does not hold an idempotency record.");
            }
            if ($data['state'] === 'completed' && is_array($data['response'] ?? null)) {
                return Claim::completed((string) $data['fingerprint'], self::response($data['response']));
            }

            return Claim::inFlight((string) $data['fingerprint']);
        }
        throw new RuntimeException("Could not claim the Redis key {$key}.");
    }

    public function complete(string $storeKey, string $token, SavedResponse $response, int $ttl): void
    {
        $json = self::json([
            'status' => $response->status,
            'headers' => $response->headers,
            'body' => base64_encode($response->body),
        ]);
        $this->script(self::COMPLETE, $this->prefix.$storeKey, [$token, $json, (string) max(1, $ttl)]);
    }

    public function release(string $storeKey, string $token): void
    {
        $this->script(self::RELEASE, $this->prefix.$storeKey, [$token]);
    }

    /** The client: the one of the constructor, or the one that its function gives. */
    private function client(): object
    {
        if ($this->connected === null) {
            $this->connected = self::checked(($this->client)());
        }

        return $this->connected;
    }

    private static function checked(mixed $client): object
    {
        if (! $client instanceof Redis && ! $client instanceof PredisClientInterface) {
            throw new InvalidArgumentException('RedisStore takes a phpredis Redis client or a Predis client.');
        }

        return $client;
    }

    private function setIfAbsent(string $key, string $value, int $px): bool
    {
        $client = $this->client();
        if ($client instanceof Redis) {
            return $client->set($key, $value, ['nx', 'px' => $px]) === true;
        }

        return $client->set($key, $value, 'PX', $px, 'NX') !== null;
    }

    /**
     * @param  list<string>  $arguments
     */
    private function script(string $lua, string $key, array $arguments): void
    {
        $client = $this->client();
        if ($client instanceof Redis) {
            $result = $client->eval($lua, [$key, ...$arguments], 1);
            if ($result === false && $client->getLastError() !== null) {
                $error = $client->getLastError();
                $client->clearLastError();
                throw new RuntimeException("Redis script failed: {$error}");
            }

            return;
        }
        $client->eval($lua, 1, $key, ...$arguments);
    }

    /**
     * @param  array<string, mixed>  $value
     */
    private static function json(array $value): string
    {
        return json_encode(
            $value,
            JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR,
        );
    }

    /**
     * @param  array<string, mixed>  $data
     */
    private static function response(array $data): SavedResponse
    {
        $headers = [];
        foreach ((array) ($data['headers'] ?? []) as $header) {
            $headers[] = [(string) $header[0], (string) $header[1]];
        }

        return new SavedResponse(
            (int) $data['status'],
            $headers,
            (string) base64_decode((string) ($data['body'] ?? ''), true),
        );
    }
}
