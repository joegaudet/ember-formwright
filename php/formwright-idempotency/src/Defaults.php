<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

/**
 * The defaults of the options. Each time is in milliseconds.
 */
final class Defaults
{
    /** The version of the Idempotency Protocol that this engine follows (protocol/VERSION). */
    public const PROTOCOL_VERSION = 1;

    /** The methods that the middleware protects. */
    public const METHODS = ['POST', 'PATCH'];

    /** How long a completed record stays: 24 hours. */
    public const TTL = 86_400_000;

    /** How long an in-flight record stays: 60 seconds. */
    public const LOCK_TIMEOUT = 60_000;

    /** A bigger request body passes with no protection: 10 MiB. */
    public const MAX_BODY_BYTES = 10_485_760;

    /** A bigger response is replayed with an empty body: 1 MiB. */
    public const MAX_RESPONSE_BYTES = 1_048_576;

    private function __construct()
    {
    }
}
