<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Conformance;

use Symfony\Component\HttpFoundation\Request;

/** The scope of the conformance app: the X-User header (FR-10). */
final class UserHeader
{
    public function __invoke(Request $request): ?string
    {
        return $request->headers->get('X-User');
    }
}
