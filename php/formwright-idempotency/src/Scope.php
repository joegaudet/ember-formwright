<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * The scope and the store key (FR-2 of the protocol).
 */
final class Scope
{
    /** The scope of a request with no user and no `Authorization` header. */
    public const ANONYMOUS = 'anonymous';

    private function __construct()
    {
    }

    /**
     * The default scope of a request: `user:<id>` for a signed-in user, else
     * `authorization:<SHA-256 of the Authorization header>`, else `anonymous`. An empty value
     * counts as no value. A user id of `0` is a user.
     *
     * @param  int|string|null  $user  The id of the user that the framework knows, if any.
     * @param  string|null  $authorization  The value of the `Authorization` header, if any.
     */
    public static function defaultScope(int|string|null $user, ?string $authorization): string
    {
        if ($user !== null && $user !== '') {
            return 'user:'.$user;
        }
        if ($authorization !== null && $authorization !== '') {
            return 'authorization:'.hash('sha256', $authorization);
        }

        return self::ANONYMOUS;
    }

    /**
     * The key of a record in the store: the hex SHA-256 of the scope, the method, the path and
     * the key, with a line feed between each part. A store dump shows no client key.
     *
     * @param  string  $scope  The scope of the request ({@see defaultScope()}).
     * @param  string  $method  The request method. It is put in upper case.
     * @param  string  $path  The request path as received, with no query string.
     * @param  string  $key  The parsed idempotency key.
     * @return string 64 lower-case hex characters.
     */
    public static function storeKey(string $scope, string $method, string $path, string $key): string
    {
        return hash('sha256', implode("\n", [$scope, strtoupper($method), $path, $key]));
    }
}
