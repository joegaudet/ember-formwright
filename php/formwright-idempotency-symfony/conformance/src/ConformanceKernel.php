<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Symfony\Conformance;

use Doctrine\Bundle\DoctrineBundle\DoctrineBundle;
use Doctrine\Bundle\MigrationsBundle\DoctrineMigrationsBundle;
use Formwright\Idempotency\Conformance\ConformanceHandler;
use Formwright\Idempotency\Conformance\Counter;
use Formwright\Idempotency\Symfony\FormwrightIdempotencyBundle;
use PDO;
use RuntimeException;
use Symfony\Bundle\FrameworkBundle\FrameworkBundle;
use Symfony\Bundle\FrameworkBundle\Kernel\MicroKernelTrait;
use Symfony\Component\DependencyInjection\Loader\Configurator\ContainerConfigurator;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Kernel;
use Symfony\Component\Routing\Loader\Configurator\RoutingConfigurator;

use function Formwright\Idempotency\Conformance\profileOptions;
use function Formwright\Idempotency\Conformance\varFolder;

/**
 * The conformance app on Symfony (FR-10 of the Idempotency Protocol): the bundle in front of each
 * route, with the options of FW_IDEM_PROFILE and the store of FW_IDEM_STORE (`sqlite`, `redis` or
 * `postgres`). The sqlite and postgres stores are the doctrine store.
 */
final class ConformanceKernel extends Kernel
{
    use MicroKernelTrait;

    private ?ConformanceHandler $handler = null;

    public function __construct()
    {
        parent::__construct('prod', false);
    }

    public function registerBundles(): iterable
    {
        yield new FrameworkBundle();
        if (self::store() !== 'redis') {
            yield new DoctrineBundle();
            yield new DoctrineMigrationsBundle();
        }
        yield new FormwrightIdempotencyBundle();
    }

    public function getProjectDir(): string
    {
        return dirname(__DIR__, 2);
    }

    public function getCacheDir(): string
    {
        return self::var().'/cache/'.(getenv('FW_IDEM_PROFILE') ?: 'default').'-'.self::store();
    }

    public function getBuildDir(): string
    {
        return $this->getCacheDir();
    }

    public function getLogDir(): string
    {
        return self::var().'/log';
    }

    /** The folder of this run: var/<PORT>. */
    public static function var(): string
    {
        return varFolder(dirname(__DIR__));
    }

    /** The store of FW_IDEM_STORE. */
    public static function store(): string
    {
        $store = getenv('FW_IDEM_STORE') ?: 'sqlite';
        if (! in_array($store, ['sqlite', 'redis', 'postgres'], true)) {
            throw new RuntimeException("FW_IDEM_STORE must be sqlite, redis or postgres, not {$store}");
        }

        return $store;
    }

    protected function configureContainer(ContainerConfigurator $container): void
    {
        $container->extension('framework', [
            'secret' => 'conformance',
            'http_method_override' => false,
            'handle_all_throwables' => true,
            'php_errors' => ['log' => true],
            'router' => ['utf8' => true],
        ]);

        $config = [...profileOptions(), 'scope' => 'conformance.scope', 'on_event' => 'conformance.on_event'];
        $store = self::store();
        if ($store === 'redis') {
            // A prefix of this app only, because other apps can share the Redis.
            $config += ['store' => 'redis', 'redis_url' => self::required('FW_IDEM_REDIS_URL'), 'prefix' => 'idempotency:php-symfony:'];
        } else {
            // Each `php -S` worker keeps its connection, as a PHP-FPM worker can.
            $container->extension('doctrine', ['dbal' => $store === 'sqlite' ? [
                'url' => 'sqlite:///'.self::var().'/store.sqlite',
                'options' => [PDO::ATTR_PERSISTENT => true],
            ] : [
                'url' => self::required('FW_IDEM_POSTGRES_URL'),
                // With a charset, DoctrineBundle does not need the server version.
                'charset' => 'utf8',
                'options' => [PDO::ATTR_PERSISTENT => true],
            ]]);
            $config += ['store' => 'doctrine'];
        }
        $container->extension('formwright_idempotency', $config);

        $services = $container->services();
        $services->set('conformance.scope', UserHeader::class);
        $services->set('conformance.on_event', NoEvents::class);
    }

    protected function configureRoutes(RoutingConfigurator $routes): void
    {
        $routes->add('health', '/_conformance/health')->methods(['GET'])->controller([$this, 'healthAction']);
        $routes->add('count', '/_conformance/count')->methods(['GET'])->controller([$this, 'countAction']);
        $routes->add('handle', '/{path}')->requirements(['path' => '.*'])->controller([$this, 'echoAction']);
    }

    public function healthAction(): Response
    {
        return $this->handler()->health();
    }

    public function countAction(Request $request): Response
    {
        return $this->handler()->count($request);
    }

    public function echoAction(Request $request): Response
    {
        return $this->handler()->handle($request);
    }

    private function handler(): ConformanceHandler
    {
        return $this->handler ??= new ConformanceHandler(new Counter(self::var().'/counts.sqlite'));
    }

    private static function required(string $name): string
    {
        $value = getenv($name);
        if ($value === false || $value === '') {
            throw new RuntimeException("{$name} is not set");
        }

        return $value;
    }
}
