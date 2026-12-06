<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Laravel;

use Closure;
use Formwright\Idempotency\IdempotencyEvent;
use Illuminate\Http\Request;

/**
 * The two options of the middleware that are functions, so they cannot be in the config file.
 * Set them in the `boot` method of a service provider.
 *
 *     Idempotency::scopeUsing(fn (Request $request) => $request->user()?->team_id);
 */
final class Idempotency
{
    /** @var (Closure(Request): (int|string|null))|null */
    private static ?Closure $scope = null;

    /** @var (Closure(IdempotencyEvent): void)|null */
    private static ?Closure $onEvent = null;

    private function __construct()
    {
    }

    /**
     * Sets the principal of a request. The default is `Auth::id()`. With no principal, the scope
     * is a hash of the `Authorization` header, else `anonymous`.
     *
     * @param  (callable(Request): (int|string|null))|null  $scope  Null restores the default.
     */
    public static function scopeUsing(?callable $scope): void
    {
        self::$scope = $scope === null ? null : Closure::fromCallable($scope);
    }

    /**
     * Sets the function that gets each event. The default writes a debug line to the Laravel
     * log for each event, and a warning for `too-large` and `anonymous-scope`.
     *
     * @param  (callable(IdempotencyEvent): void)|null  $onEvent  Null restores the default.
     */
    public static function onEventUsing(?callable $onEvent): void
    {
        self::$onEvent = $onEvent === null ? null : Closure::fromCallable($onEvent);
    }

    /**
     * The principal of a request.
     */
    public static function principal(Request $request): int|string|null
    {
        if (self::$scope !== null) {
            return (self::$scope)($request);
        }
        $id = app('auth')->id();

        return is_int($id) || is_string($id) ? $id : null;
    }

    /**
     * @return (Closure(IdempotencyEvent): void)|null
     */
    public static function onEvent(): ?Closure
    {
        return self::$onEvent;
    }
}
