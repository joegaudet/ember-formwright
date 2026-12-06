<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Laravel;

use Closure;
use Formwright\Idempotency\HttpFoundation\HttpFoundationAdapter;
use Illuminate\Http\Request;
use InvalidArgumentException;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * The route middleware `idempotent`: each POST and PATCH with an `Idempotency-Key` runs one time.
 *
 *     Route::post('/orders', StoreOrder::class)->middleware('idempotent');
 *     Route::post('/payments', StorePayment::class)->middleware('idempotent:required');
 *
 * The parameter `required` refuses a request with no key on the route, and `optional` accepts
 * one when the config says `'required' => true`.
 */
final class Idempotent
{
    public function __construct(private readonly HttpFoundationAdapter $adapter)
    {
    }

    /**
     * @param  Closure(Request): Response  $next
     * @param  'required'|'optional'|null  $mode
     */
    public function handle(Request $request, Closure $next, ?string $mode = null): Response
    {
        $required = match ($mode) {
            null, '' => null,
            'required' => true,
            'optional' => false,
            default => throw new InvalidArgumentException("idempotent:{$mode} is not a mode. Use required or optional."),
        };
        $begin = $this->adapter->begin($request, Idempotency::principal(...), $required);
        if ($begin->action === 'pass') {
            return $next($request);
        }
        if ($begin->action === 'respond') {
            return HttpFoundationAdapter::toResponse($begin->response);
        }

        try {
            $response = $next($request);
        } catch (Throwable $error) {
            $this->adapter->abort($begin->ticket);
            throw $error;
        }
        // The router turns an exception of the handler into a response, and keeps the exception.
        if (isset($response->exception) && $response->exception instanceof Throwable) {
            $this->adapter->abort($begin->ticket);

            return $response;
        }

        return $this->adapter->finish($begin->ticket, $response);
    }
}
