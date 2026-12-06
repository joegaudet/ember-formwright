<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

use Closure;

/**
 * One request, as an adapter gives it to the engine.
 */
final class EngineRequest
{
    /** @var Closure(): string */
    public readonly Closure $scope;

    /** @var Closure(): (string|ParsedForm) */
    public readonly Closure $body;

    /**
     * @param  string  $method  The request method.
     * @param  string  $path  The path as received, with no query string.
     * @param  string  $target  The path and the query string as received.
     * @param  string|null  $key  The value of the `Idempotency-Key` header, or null.
     * @param  string|null  $contentType  The value of the `Content-Type` header.
     * @param  int|null  $contentLength  The value of the `Content-Length` header, when the adapter
     *                                   knows it.
     * @param  callable(): string  $scope  The scope of the request ({@see Scope::defaultScope()}).
     *                                     The engine calls it only for a protected request.
     * @param  callable(): (string|ParsedForm)  $body  The raw body, or the form that PHP parsed
     *                                                 when it has no raw body. The engine calls it only for a protected request, and one time.
     * @param  bool|null  $required  A value for this request that wins over the `required`
     *                               option, for example from a route middleware parameter.
     */
    public function __construct(
        public readonly string $method,
        public readonly string $path,
        public readonly string $target,
        public readonly ?string $key,
        public readonly ?string $contentType,
        public readonly ?int $contentLength,
        callable $scope,
        callable $body,
        public readonly ?bool $required = null,
    ) {
        $this->scope = Closure::fromCallable($scope);
        $this->body = Closure::fromCallable($body);
    }
}
