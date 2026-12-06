<?php

declare(strict_types=1);

namespace Formwright\Idempotency\Conformance;

use PDO;
use RuntimeException;
use Symfony\Component\HttpFoundation\Cookie;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

// The handler of the PHP conformance apps (FR-10 of the Idempotency Protocol), on HttpFoundation,
// so that the Laravel app and the Symfony app use the same code. It does the work of
// conformanceHandler() in packages/idempotency-conformance/src/app.ts.
//
// `php -S` runs each request in one of its worker processes, so the counts are in a SQLite file
// that each worker shares.

/**
 * The options of the middleware for a profile of FW_IDEM_PROFILE, in the keys of the config.
 *
 * @return array<string, mixed>
 */
function profileOptions(): array
{
    $profile = getenv('FW_IDEM_PROFILE') ?: 'default';

    return match ($profile) {
        'default' => ['required' => ['/required']],
        'custom' => [
            'methods' => ['POST', 'PATCH', 'PUT'],
            'required' => true,
            'ttl' => 2_000,
            'lock_timeout' => 2_000,
            'save_server_errors' => true,
            'max_body_bytes' => 2_048,
            'max_response_bytes' => 1_024,
            'save_headers' => ['X-Saved'],
        ],
        default => throw new RuntimeException("FW_IDEM_PROFILE must be default or custom, not {$profile}"),
    };
}

/**
 * The folder of the files of one app: its port, under the `var` folder of the app.
 */
function varFolder(string $app): string
{
    $folder = $app.'/var/'.(getenv('PORT') ?: 'default');
    if (! is_dir($folder)) {
        mkdir($folder, 0777, true);
    }

    return $folder;
}

/**
 * The calls of the handler for each path, in a SQLite file.
 */
final class Counter
{
    private ?PDO $pdo = null;

    public function __construct(private readonly string $file)
    {
    }

    /** Makes the file again, with no counts. */
    public static function reset(string $file): void
    {
        foreach ([$file, "{$file}-wal", "{$file}-shm"] as $path) {
            if (file_exists($path)) {
                unlink($path);
            }
        }
        $counter = new self($file);
        $counter->pdo()->exec('PRAGMA journal_mode = WAL');
        $counter->pdo()->exec('CREATE TABLE counts (path TEXT PRIMARY KEY, n INTEGER NOT NULL)');
    }

    public function increment(string $path): int
    {
        $statement = $this->pdo()->prepare(
            'INSERT INTO counts (path, n) VALUES (?, 1) ON CONFLICT (path) DO UPDATE SET n = n + 1 RETURNING n',
        );
        $statement->execute([$path]);

        return (int) $statement->fetchColumn();
    }

    public function get(string $path): int
    {
        $statement = $this->pdo()->prepare('SELECT n FROM counts WHERE path = ?');
        $statement->execute([$path]);

        return (int) $statement->fetchColumn();
    }

    private function pdo(): PDO
    {
        return $this->pdo ??= new PDO('sqlite:'.$this->file, options: [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_TIMEOUT => 30,
        ]);
    }
}

/**
 * The three kinds of route of a conformance app.
 */
final class ConformanceHandler
{
    public function __construct(private readonly Counter $counts)
    {
    }

    /** `GET /_conformance/health`: 200 when the app is ready. */
    public function health(): Response
    {
        return new Response('ok');
    }

    /** `GET /_conformance/count?path=<path>`: the calls of the handler for the path. */
    public function count(Request $request): Response
    {
        return new JsonResponse(['count' => $this->counts->get((string) $request->query->get('path', ''))]);
    }

    /**
     * Each other route: count the call, read the body, wait `X-Respond-Delay` ms, throw for
     * `X-Respond-Throw`, then answer `X-Respond-Status` (default 201) with a JSON body and a
     * padding of `X-Respond-Size` characters.
     */
    public function handle(Request $request): Response
    {
        $uri = $request->getRequestUri();
        $path = explode('?', $uri, 2)[0];
        $count = $this->counts->increment($path);
        $body = (string) $request->getContent();
        $delay = (int) $request->headers->get('X-Respond-Delay', '0');
        if ($delay > 0) {
            usleep($delay * 1000);
        }
        if ((string) $request->headers->get('X-Respond-Throw', '') !== '') {
            throw new RuntimeException('X-Respond-Throw');
        }
        $status = (int) ($request->headers->get('X-Respond-Status') ?: 201);
        $size = (int) $request->headers->get('X-Respond-Size', '0');
        $json = json_encode([
            'count' => $count,
            'method' => $request->getMethod(),
            'path' => $path,
            'bodySha256' => hash('sha256', $body),
            'bodyBytes' => strlen($body),
            'padding' => str_repeat('x', $size),
        ], JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $response = new Response($json, $status, [
            'Content-Type' => 'application/json',
            'Location' => "{$path}/{$count}",
            'ETag' => "\"{$count}\"",
            'X-Saved' => (string) $count,
            'X-Request-Id' => (string) $count,
        ]);
        $response->headers->setCookie(Cookie::create('session', (string) $count));

        return $response;
    }
}
