<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Tests\Support;

use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\KernelEvents;
use Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorageInterface;
use Symfony\Component\Security\Core\Authentication\Token\UsernamePasswordToken;
use Symfony\Component\Security\Core\User\InMemoryUser;

/** Logs in the user of the X-User header, as a firewall does before the bundle runs. */
final class HeaderFirewall implements EventSubscriberInterface
{
    public function __construct(private readonly TokenStorageInterface $tokens)
    {
    }

    public static function getSubscribedEvents(): array
    {
        return [KernelEvents::REQUEST => ['onRequest', 8]];
    }

    public function onRequest(RequestEvent $event): void
    {
        $user = $event->getRequest()->headers->get('X-User');
        $this->tokens->setToken($user === null ? null : new UsernamePasswordToken(new InMemoryUser($user, null), 'main'));
    }
}
