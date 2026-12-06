<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Tests\Support;

use Symfony\Component\HttpFoundation\Request;

/** A scope service: the X-Tenant header. */
final class HeaderScope
{
    public function __invoke(Request $request): ?string
    {
        return $request->headers->get('X-Tenant');
    }
}
