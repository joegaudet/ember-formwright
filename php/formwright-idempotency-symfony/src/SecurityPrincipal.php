<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony;

use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorageInterface;

/**
 * The default principal: the user identifier of the security token. With no token, or with no
 * security component, the principal is null, and the scope comes from the Authorization header.
 */
final class SecurityPrincipal
{
    public function __construct(private readonly ?TokenStorageInterface $tokens = null)
    {
    }

    public function __invoke(Request $request): ?string
    {
        $identifier = $this->tokens?->getToken()?->getUserIdentifier();

        return $identifier === null || $identifier === '' ? null : $identifier;
    }
}
