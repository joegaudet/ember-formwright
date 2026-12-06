<?php

declare(strict_types=1);

namespace Formwright\Idempotency\HttpFoundation;

use Closure;
use Formwright\Idempotency\Begin;
use Formwright\Idempotency\EngineRequest;
use Formwright\Idempotency\Fingerprint;
use Formwright\Idempotency\IdempotencyEngine;
use Formwright\Idempotency\Key;
use Formwright\Idempotency\ParsedFile;
use Formwright\Idempotency\ParsedForm;
use Formwright\Idempotency\SavedResponse;
use Formwright\Idempotency\Scope;
use Formwright\Idempotency\Ticket;
use Symfony\Component\HttpFoundation\File\UploadedFile;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * The engine on Symfony HttpFoundation. The Laravel middleware and the Symfony subscriber use
 * it, because a Laravel request is an HttpFoundation request.
 */
final class HttpFoundationAdapter
{
    public function __construct(private readonly IdempotencyEngine $engine)
    {
    }

    public function engine(): IdempotencyEngine
    {
        return $this->engine;
    }

    /**
     * Steps 1 to 6 of the protocol for one request.
     *
     * @param  Request  $request  The request.
     * @param  callable(Request): (int|string|null)  $user  The principal of the request, or null.
     * @param  bool|null  $required  A value that wins over the `required` option, or null.
     */
    public function begin(Request $request, callable $user, ?bool $required = null): Begin
    {
        return $this->engine->begin(self::engineRequest($request, Closure::fromCallable($user), $required));
    }

    /**
     * Step 7: saves or releases the record by the status of the response.
     *
     * @return Response The response to send. It is a new response when the handler gave a
     *                  streamed response, because the middleware read its content.
     */
    public function finish(Ticket $ticket, Response $response): Response
    {
        $content = $response->getContent();
        if ($content === false) {
            ob_start();
            try {
                $response->sendContent();
            } finally {
                $content = (string) ob_get_clean();
            }
            // Symfony 8.1 deprecates a write to Response::$headers. The constructor takes the
            // headers, and the Set-Cookie lines give the cookies.
            $response = new Response($content, $response->getStatusCode(), $response->headers->allPreserveCase());
        }
        $headers = [];
        foreach ($response->headers->allPreserveCaseWithoutCookies() as $name => $values) {
            foreach ($values as $value) {
                $headers[] = [(string) $name, (string) $value];
            }
        }
        $this->engine->finish($ticket, new SavedResponse($response->getStatusCode(), $headers, (string) $content));

        return $response;
    }

    /** Releases the record after an exception in the handler. */
    public function abort(Ticket $ticket): void
    {
        $this->engine->abort($ticket);
    }

    /**
     * An HttpFoundation response from a saved response: a replay or a problem.
     */
    public static function toResponse(SavedResponse $saved): Response
    {
        $response = new Response($saved->body, $saved->status);
        $grouped = [];
        foreach ($saved->headers as [$name, $value]) {
            $grouped[$name][] = $value;
        }
        foreach ($grouped as $name => $values) {
            $response->headers->set($name, $values);
        }

        return $response;
    }

    /**
     * The engine request of an HttpFoundation request.
     *
     * @param  Closure(Request): (int|string|null)  $user
     */
    public static function engineRequest(Request $request, Closure $user, ?bool $required = null): EngineRequest
    {
        $uri = $request->getRequestUri();
        $mark = strpos($uri, '?');
        $path = $mark === false ? $uri : substr($uri, 0, $mark);
        $query = $mark === false ? '' : substr($uri, $mark + 1);
        $keys = $request->headers->all(strtolower(Key::HEADER));
        $length = (string) $request->headers->get('Content-Length', '');

        return new EngineRequest(
            method: $request->getMethod(),
            path: $path,
            target: $query === '' ? $path : "{$path}?{$query}",
            key: $keys === [] ? null : implode(', ', $keys),
            contentType: $request->headers->get('Content-Type'),
            contentLength: ctype_digit($length) ? (int) $length : null,
            scope: fn () => Scope::defaultScope($user($request), $request->headers->get('Authorization')),
            body: fn () => self::body($request),
            required: $required,
        );
    }

    /**
     * The raw body, or the parsed form when PHP read a multipart body into `$_POST` and
     * `$_FILES` (see {@see ParsedForm}).
     */
    private static function body(Request $request): string|ParsedForm
    {
        $raw = (string) $request->getContent();
        if ($raw !== '' || Fingerprint::boundaryOf($request->headers->get('Content-Type')) === null) {
            return $raw;
        }
        $fields = $request->request->all();
        $files = self::files($request->files->all());
        if ($fields === [] && $files === []) {
            return $raw;
        }
        $length = (string) $request->headers->get('Content-Length', '');

        return new ParsedForm($fields, $files, ctype_digit($length) ? (int) $length : null);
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
            } elseif ($value instanceof UploadedFile) {
                $ok = $value->getError() === UPLOAD_ERR_OK;
                $out[] = new ParsedFile(
                    $name,
                    $value->getClientOriginalName(),
                    $value->getClientMimeType(),
                    $value->getError(),
                    path: $ok ? $value->getPathname() : null,
                );
            }
        }

        return $out;
    }
}
