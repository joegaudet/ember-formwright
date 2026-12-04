<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * The result of {@see Key::parseKey()}: `valid` with the key, `missing`, or `invalid`.
 */
final class KeyResult
{
    /**
     * @param  'valid'|'missing'|'invalid'  $result
     */
    private function __construct(
        public readonly string $result,
        public readonly ?string $key = null,
    ) {
    }

    public static function valid(string $key): self
    {
        return new self('valid', $key);
    }

    public static function missing(): self
    {
        return new self('missing');
    }

    public static function invalid(): self
    {
        return new self('invalid');
    }

    /**
     * The result in the form of keys.json: `['result' => 'valid', 'key' => '…']`.
     *
     * @return array{result: string, key?: string}
     */
    public function toArray(): array
    {
        return $this->key === null
            ? ['result' => $this->result]
            : ['result' => $this->result, 'key' => $this->key];
    }
}
