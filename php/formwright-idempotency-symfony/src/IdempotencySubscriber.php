<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony;

use Closure;
use Formwright\Idempotency\HttpFoundation\HttpFoundationAdapter;
use Formwright\Idempotency\Ticket;
use LogicException;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\Event\ResponseEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Runs the protocol around the controller of each main request.
 *
 * - kernel.request (priority 0, after the router and the firewall): parses the key, and
 *   claims it, replays the saved response or sends a problem.
 * - kernel.response (priority -1024, after the listeners that change the response): saves or
 *   releases the record by the status.
 * - kernel.exception (priority 1024, before the error listener): releases the record.
 *
 * The route default `_idempotency` changes one route: `required` refuses a request with no key,
 * `optional` accepts one when the config says `required: true`, and `false` turns the
 * protection off.
 */
final class IdempotencySubscriber implements EventSubscriberInterface
{
    /** The request attribute that keeps the ticket between the request and the response. */
    public const TICKET = '_idempotency_ticket';

    /** The route default that changes one route. */
    public const ROUTE_DEFAULT = '_idempotency';

    /** @var Closure(Request): (int|string|null) */
    private readonly Closure $principal;

    /**
     * @param  callable(Request): (int|string|null)  $principal  The principal of a request, or null.
     */
    public function __construct(private readonly HttpFoundationAdapter $adapter, callable $principal)
    {
        $this->principal = Closure::fromCallable($principal);
    }

    public static function getSubscribedEvents(): array
    {
        return [
            KernelEvents::REQUEST => ['onRequest', 0],
            KernelEvents::RESPONSE => ['onResponse', -1024],
            KernelEvents::EXCEPTION => ['onException', 1024],
        ];
    }

    public function onRequest(RequestEvent $event): void
    {
        if (! $event->isMainRequest()) {
            return;
        }
        $request = $event->getRequest();
        $mode = $request->attributes->get(self::ROUTE_DEFAULT);
        $required = match ($mode) {
            null, '' => null,
            'required' => true,
            'optional' => false,
            false, 'off' => 'off',
            default => throw new LogicException('The route default _idempotency must be required, optional or false, not '.get_debug_type($mode).' '.json_encode($mode).'.'),
        };
        if ($required === 'off') {
            return;
        }

        $begin = $this->adapter->begin($request, $this->principal, $required);
        if ($begin->action === 'respond') {
            $event->setResponse(HttpFoundationAdapter::toResponse($begin->response));
        } elseif ($begin->action === 'proceed') {
            $request->attributes->set(self::TICKET, $begin->ticket);
        }
    }

    public function onResponse(ResponseEvent $event): void
    {
        $ticket = $this->takeTicket($event->getRequest(), $event->isMainRequest());
        if ($ticket !== null) {
            $event->setResponse($this->adapter->finish($ticket, $event->getResponse()));
        }
    }

    public function onException(ExceptionEvent $event): void
    {
        $ticket = $this->takeTicket($event->getRequest(), $event->isMainRequest());
        if ($ticket !== null) {
            $this->adapter->abort($ticket);
        }
    }

    private function takeTicket(Request $request, bool $main): ?Ticket
    {
        $ticket = $main ? $request->attributes->get(self::TICKET) : null;
        if (! $ticket instanceof Ticket) {
            return null;
        }
        $request->attributes->remove(self::TICKET);

        return $ticket;
    }
}
