<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Tests;

use Doctrine\Bundle\DoctrineBundle\DoctrineBundle;
use Doctrine\Bundle\MigrationsBundle\DoctrineMigrationsBundle;
use Formwright\Idempotency\Store\MemoryStore;
use Formwright\Idempotency\Symfony\FormwrightIdempotencyBundle;
use Formwright\Idempotency\Symfony\Tests\Support\ArrayLogger;
use Formwright\Idempotency\Symfony\Tests\Support\EventList;
use Formwright\Idempotency\Symfony\Tests\Support\HeaderFirewall;
use Formwright\Idempotency\Symfony\Tests\Support\HeaderScope;
use Predis\Client as PredisClient;
use RuntimeException;
use Symfony\Bundle\FrameworkBundle\FrameworkBundle;
use Symfony\Bundle\FrameworkBundle\Kernel\MicroKernelTrait;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Kernel;
use Symfony\Component\Routing\Loader\Configurator\RoutingConfigurator;
use Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorage;
use Symfony\Component\Security\Core\Authentication\Token\Storage\TokenStorageInterface;

use function Symfony\Component\DependencyInjection\Loader\Configurator\service;

/**
 * A Symfony app with the bundle and the routes of the tests. The bundle config comes from the
 * constructor. With `doctrine: true`, the app also has DoctrineBundle and the migrations bundle,
 * on a SQLite file.
 */
final class TestKernel extends Kernel
{
    use MicroKernelTrait;

    /** The calls of each route handler. */
    public static int $count = 0;

    /**
     * @param  array<string, mixed>  $config  The config of formwright_idempotency.
     * @param  string|null  $database  A SQLite file for DoctrineBundle, or null for no Doctrine.
     */
    public function __construct(
        private readonly array $config = ['store' => 'memory'],
        private readonly ?string $database = null,
        private readonly bool $security = true,
    ) {
        parent::__construct('test', false);
    }

    public function registerBundles(): iterable
    {
        yield new FrameworkBundle();
        if ($this->database !== null) {
            yield new DoctrineBundle();
            yield new DoctrineMigrationsBundle();
        }
        yield new FormwrightIdempotencyBundle();
    }

    public function getProjectDir(): string
    {
        return dirname(__DIR__);
    }

    public function getCacheDir(): string
    {
        return self::folder().'/'.md5(serialize([$this->config, $this->database, $this->security])).'/cache';
    }

    public function getBuildDir(): string
    {
        return $this->getCacheDir();
    }

    public function getLogDir(): string
    {
        return self::folder().'/log';
    }

    /** The folder of the caches of this test run. */
    public static function folder(): string
    {
        return sys_get_temp_dir().'/formwright-idempotency-symfony-tests-'.getmypid();
    }

    protected function configureContainer(ContainerConfigurator $container): void
    {
        $container->extension('framework', [
            'test' => true,
            'secret' => 'test',
            'http_method_override' => false,
            'handle_all_throwables' => true,
            'php_errors' => ['log' => true],
            'router' => ['utf8' => true],
        ]);
        $container->extension('formwright_idempotency', $this->config);
        if ($this->database !== null) {
            $container->extension('doctrine', ['dbal' => ['url' => 'sqlite:///'.$this->database]]);
        }

        $services = $container->services();
        $services->set('logger', ArrayLogger::class)->public();
        $services->set('test.scope', HeaderScope::class)->public();
        $services->set('test.on_event', EventList::class)->public();
        $services->set('test.store', MemoryStore::class)->public();
        $services->set('test.redis', PredisClient::class)
            ->args([getenv('FW_IDEM_REDIS_URL') ?: 'redis://127.0.0.1:6379'])
            ->public();
        if ($this->security) {
            $services->set('security.token_storage', TokenStorage::class)->public();
            $services->alias(TokenStorageInterface::class, 'security.token_storage');
            $services->set(HeaderFirewall::class)
                ->args([service('security.token_storage')])
                ->tag('kernel.event_subscriber');
        }
    }

    protected function configureRoutes(RoutingConfigurator $routes): void
    {
        $routes->add('orders', '/orders')->methods(['POST', 'PATCH', 'PUT'])->controller([$this, 'order']);
        $routes->add('payments', '/payments')->methods(['POST'])->controller([$this, 'order'])
            ->defaults(['_idempotency' => 'required']);
        $routes->add('optional', '/optional')->methods(['POST'])->controller([$this, 'order'])
            ->defaults(['_idempotency' => 'optional']);
        $routes->add('off', '/off')->methods(['POST'])->controller([$this, 'order'])
            ->defaults(['_idempotency' => false]);
        $routes->add('stream', '/stream')->methods(['POST'])->controller([$this, 'stream']);
        $routes->add('again', '/again')->methods(['POST'])->controller([$this, 'again']);
    }

    public function order(Request $request): Response
    {
        self::$count++;
        if ($request->headers->has('X-Throw')) {
            throw new RuntimeException('boom');
        }
        $id = 40 + self::$count;
        $response = new JsonResponse(
            ['id' => $id, 'echo' => $request->getContent(), 'sku' => $request->request->get('sku')],
            (int) ($request->headers->get('X-Status') ?: 201),
        );
        $response->headers->set('Location', "/orders/{$id}");
        $response->headers->set('X-Request-Id', (string) self::$count);
        $response->headers->setCookie(Cookie::create('session', (string) self::$count));

        return $response;
    }

    public function stream(): StreamedResponse
    {
        self::$count++;

        return new StreamedResponse(function () {
            echo 'part one, ';
            echo 'part two';
        }, 201, ['Content-Type' => 'text/plain']);
    }

    /** Sends the same request again while the first one runs: the second one is in flight. */
    public function again(Request $request): Response
    {
        self::$count++;
        $inner = Request::create('/again', 'POST', server: [
            'HTTP_IDEMPOTENCY_KEY' => (string) $request->headers->get('Idempotency-Key'),
            'CONTENT_TYPE' => 'application/json',
        ], content: $request->getContent());
        $response = $this->getContainer()->get('http_kernel')->handle($inner);

        return new JsonResponse(['inner' => $response->getStatusCode(), 'type' => json_decode((string) $response->getContent(), true)['type'] ?? null], 201);
    }
}
