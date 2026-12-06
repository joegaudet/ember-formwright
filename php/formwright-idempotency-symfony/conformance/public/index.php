<?php

declare(strict_types=1);

use Formwright\Idempotency\Symfony\Conformance\ConformanceKernel;
use Symfony\Component\HttpFoundation\Request;

require __DIR__.'/../../vendor/autoload.php';
require_once __DIR__.'/../../../conformance/ConformanceHandler.php';

$kernel = new ConformanceKernel();
$request = Request::createFromGlobals();
$response = $kernel->handle($request);
$response->send();
$kernel->terminate($request, $response);
