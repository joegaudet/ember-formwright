<?php

declare(strict_types=1);

// The options of the `idempotent` middleware (formwright/idempotency-laravel). Each time is in
// milliseconds. The names and the defaults are the same in each Formwright middleware.

return [

    // Where the records are: `database` (the table of the migration), `redis`, `memory` (tests
    // only, because PHP shares no memory between requests), or the class name of a store.
    'store' => env('IDEMPOTENCY_STORE', 'database'),

    // The database connection of the `database` store. Null is the default connection.
    'connection' => env('IDEMPOTENCY_DB_CONNECTION'),

    // The table of the `database` store.
    'table' => 'idempotency_records',

    // The Redis connection of the `redis` store (config/database.php), and the key prefix.
    'redis_connection' => env('IDEMPOTENCY_REDIS_CONNECTION', 'default'),
    'prefix' => 'idempotency:',

    // The methods to protect.
    'methods' => ['POST', 'PATCH'],

    // Refuse a request with no key: true for each route, or a list of paths. A route can also
    // use the middleware `idempotent:required`.
    'required' => false,

    // How long a completed record stays: 24 hours.
    'ttl' => 86_400_000,

    // How long an in-flight record stays: 60 seconds.
    'lock_timeout' => 60_000,

    // Save a 5xx response too.
    'save_server_errors' => false,

    // A bigger request body passes with no protection: 10 MiB.
    'max_body_bytes' => 10_485_760,

    // A bigger response is replayed with an empty body: 1 MiB.
    'max_response_bytes' => 1_048_576,

    // More response headers to keep.
    'save_headers' => [],

];
