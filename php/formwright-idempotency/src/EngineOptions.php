<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

use Closure;
use Formwright\Idempotency\Store\IdempotencyStore;
use InvalidArgumentException;
use Psr\Log\LoggerInterface;

/**
 * The options that each PHP middleware shares, with the names and the defaults of the other
 * languages. Each time is in milliseconds.
 */
final class EngineOptions
{
    /** @var list<string> The methods to protect, in upper case. */
    public readonly array $methods;

    /** @var bool|list<string>|Closure(string, string): bool */
    public readonly bool|array|Closure $required;

    /** @var list<string> */
    public readonly array $saveHeaders;

    /** @var (Closure(IdempotencyEvent): void)|null */
    public readonly ?Closure $onEvent;

    /**
     * @param  IdempotencyStore  $store  The place that keeps the records.
     * @param  list<string>  $methods  The methods to protect. The default is POST and PATCH.
     * @param  bool|list<string>|callable(string, string): bool  $required  Refuse a request with no
     *                                                                       key: true for each route, a list of paths, or a function of the path and the method.
     *                                                                       The default is false.
     * @param  int  $ttl  How long a completed record stays. The default is 24 hours.
     * @param  int  $lockTimeout  How long an in-flight record stays. The default is 60 seconds.
     * @param  bool  $saveServerErrors  Save a 5xx response too. The default is false.
     * @param  int  $maxBodyBytes  A bigger request body passes with no protection. The default is
     *                             10 MiB.
     * @param  int  $maxResponseBytes  A bigger response is replayed with an empty body. The default
     *                                 is 1 MiB.
     * @param  list<string>  $saveHeaders  More response headers to keep.
     * @param  callable(IdempotencyEvent): void|null  $onEvent  Gets each event. The default writes a
     *                                                          debug line to the logger for each event, and a warning for too-large and
     *                                                          anonymous-scope. With no logger, it writes the two warnings to the PHP error log.
     * @param  LoggerInterface|null  $logger  The logger of the framework, for the default onEvent.
     */
    public function __construct(
        public readonly IdempotencyStore $store,
        array $methods = Defaults::METHODS,
        bool|array|callable $required = false,
        public readonly int $ttl = Defaults::TTL,
        public readonly int $lockTimeout = Defaults::LOCK_TIMEOUT,
        public readonly bool $saveServerErrors = false,
        public readonly int $maxBodyBytes = Defaults::MAX_BODY_BYTES,
        public readonly int $maxResponseBytes = Defaults::MAX_RESPONSE_BYTES,
        array $saveHeaders = [],
        ?callable $onEvent = null,
        public readonly ?LoggerInterface $logger = null,
    ) {
        $this->methods = array_values(array_map(fn ($m) => strtoupper((string) $m), $methods));
        $this->required = is_bool($required) || is_array($required)
            ? (is_array($required) ? array_values(array_map('strval', $required)) : $required)
            : Closure::fromCallable($required);
        $this->saveHeaders = array_values(array_map('strval', $saveHeaders));
        $this->onEvent = $onEvent === null ? null : Closure::fromCallable($onEvent);
    }

    /**
     * Options from a config array, as in the Laravel config file and the Symfony bundle. A key can
     * be in snake_case (`lock_timeout`) or in camelCase (`lockTimeout`).
     *
     * @param  array<string, mixed>  $config
     */
    public static function fromArray(IdempotencyStore $store, array $config, ?LoggerInterface $logger = null): self
    {
        $names = [
            'methods' => 'methods',
            'required' => 'required',
            'ttl' => 'ttl',
            'lock_timeout' => 'lockTimeout',
            'save_server_errors' => 'saveServerErrors',
            'max_body_bytes' => 'maxBodyBytes',
            'max_response_bytes' => 'maxResponseBytes',
            'save_headers' => 'saveHeaders',
            'on_event' => 'onEvent',
        ];
        $arguments = [];
        foreach ($config as $key => $value) {
            $name = $names[$key] ?? (in_array($key, $names, true) ? $key : null);
            if ($name === null) {
                throw new InvalidArgumentException("Unknown idempotency option {$key}.");
            }
            if ($value !== null) {
                $arguments[$name] = $value;
            }
        }

        return new self($store, ...$arguments, logger: $logger);
    }

    /**
     * Whether a route refuses a request with no key.
     */
    public function isRequired(string $path, string $method): bool
    {
        if (is_bool($this->required)) {
            return $this->required;
        }
        if (is_array($this->required)) {
            return in_array($path, $this->required, true);
        }

        return (bool) ($this->required)($path, $method);
    }
}
