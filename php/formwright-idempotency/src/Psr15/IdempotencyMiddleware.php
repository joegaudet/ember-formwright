<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Psr15;

use Closure;
use Formwright\Idempotency\EngineOptions;
use Formwright\Idempotency\EngineRequest;
use Formwright\Idempotency\Fingerprint;
use Formwright\Idempotency\IdempotencyEngine;
use Formwright\Idempotency\Key;
use Formwright\Idempotency\ParsedFile;
use Formwright\Idempotency\ParsedForm;
use Formwright\Idempotency\SavedResponse;
use Formwright\Idempotency\Scope;
use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\StreamFactoryInterface;
use Psr\Http\Message\UploadedFileInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Throwable;

/**
 * A PSR-15 middleware that runs each POST and PATCH with an `Idempotency-Key` one time. It works
 * with each PSR-15 framework: Slim, Mezzio and the others.
 *
 *     $app->add(new IdempotencyMiddleware(
 *         new EngineOptions(store: RedisStore::fromUrl('redis://127.0.0.1:6379')),
 *         $psr17Factory,
 *         $psr17Factory,
 *     ));
 */
final class IdempotencyMiddleware implements MiddlewareInterface
{
    private const NO_BODY = [101, 103, 204, 205, 304];

    private readonly IdempotencyEngine $engine;

    /** @var (Closure(ServerRequestInterface): (int|string|null))|null */
    private readonly ?Closure $scope;

    /**
     * @param  EngineOptions|IdempotencyEngine  $options  The store and the options, or an engine.
     * @param  ResponseFactoryInterface  $responses  Makes the replays and the problems.
     * @param  StreamFactoryInterface  $streams  Makes their bodies.
     * @param  callable(ServerRequestInterface): (int|string|null)|null  $scope  The principal of a
     *                                                                          request, for example the id of the user. With no value, the scope is a hash of the
     *                                                                          `Authorization` header, else `anonymous`.
     */
    public function __construct(
        EngineOptions|IdempotencyEngine $options,
        private readonly ResponseFactoryInterface $responses,
        private readonly StreamFactoryInterface $streams,
        ?callable $scope = null,
    ) {
        $this->engine = $options instanceof IdempotencyEngine ? $options : new IdempotencyEngine($options);
        $this->scope = $scope === null ? null : Closure::fromCallable($scope);
    }

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $uri = $request->getUri();
        $path = $uri->getPath() === '' ? '/' : $uri->getPath();
        $query = $uri->getQuery();
        $length = $request->getHeaderLine('Content-Length');
        $begin = $this->engine->begin(new EngineRequest(
            method: $request->getMethod(),
            path: $path,
            target: $query === '' ? $path : "{$path}?{$query}",
            key: $request->hasHeader(Key::HEADER) ? $request->getHeaderLine(Key::HEADER) : null,
            contentType: $request->hasHeader('Content-Type') ? $request->getHeaderLine('Content-Type') : null,
            contentLength: ctype_digit($length) ? (int) $length : null,
            scope: fn () => Scope::defaultScope(
                $this->scope === null ? null : ($this->scope)($request),
                $request->hasHeader('Authorization') ? $request->getHeaderLine('Authorization') : null,
            ),
            body: fn () => self::body($request),
        ));
        if ($begin->action === 'pass') {
            return $handler->handle($request);
        }
        if ($begin->action === 'respond') {
            return $this->toResponse($begin->response);
        }

        try {
            $response = $handler->handle($request);
        } catch (Throwable $error) {
            $this->engine->abort($begin->ticket);
            throw $error;
        }
        $body = (string) $response->getBody();
        $headers = [];
        foreach ($response->getHeaders() as $name => $values) {
            foreach ($values as $value) {
                $headers[] = [(string) $name, $value];
            }
        }
        $this->engine->finish($begin->ticket, new SavedResponse($response->getStatusCode(), $headers, $body));

        return $response->withBody($this->streams->createStream($body));
    }

    /**
     * A PSR-7 response from a saved response.
     */
    public function toResponse(SavedResponse $saved): ResponseInterface
    {
        $response = $this->responses->createResponse($saved->status);
        foreach ($saved->headers as [$name, $value]) {
            $response = $response->withAddedHeader($name, $value);
        }
        if (in_array($saved->status, self::NO_BODY, true) || $saved->body === '') {
            return $response;
        }

        return $response->withBody($this->streams->createStream($saved->body));
    }

    /**
     * The raw body, or the parsed form when PHP read a multipart body into `$_POST` and
     * `$_FILES` (see {@see ParsedForm}).
     */
    private static function body(ServerRequestInterface $request): string|ParsedForm
    {
        $stream = $request->getBody();
        if ($stream->isSeekable()) {
            $stream->rewind();
        }
        $raw = $stream->getContents();
        if ($stream->isSeekable()) {
            $stream->rewind();
        }
        if ($raw !== '' || Fingerprint::boundaryOf($request->getHeaderLine('Content-Type')) === null) {
            return $raw;
        }
        $fields = $request->getParsedBody();
        $files = self::files($request->getUploadedFiles());
        if ((! is_array($fields) || $fields === []) && $files === []) {
            return $raw;
        }
        $length = $request->getHeaderLine('Content-Length');

        return new ParsedForm(is_array($fields) ? $fields : [], $files, ctype_digit($length) ? (int) $length : null);
    }

    /**
     * @param  array<array-key, mixed>  $tree
     * @return list<ParsedFile>
     */
    private static function files(array $tree, ?string $prefix = null): array
    {
        $out = [];
        foreach ($tree as $key => $value) {
            $name = $prefix === null ? (string) $key : "{$prefix}[{$key}]";
            if (is_array($value)) {
                array_push($out, ...self::files($value, $name));
            } elseif ($value instanceof UploadedFileInterface) {
                $out[] = new ParsedFile(
                    $name,
                    (string) $value->getClientFilename(),
                    (string) $value->getClientMediaType(),
                    $value->getError(),
                    stream: $value->getError() === UPLOAD_ERR_OK ? $value->getStream() : null,
                );
            }
        }

        return $out;
    }
}
