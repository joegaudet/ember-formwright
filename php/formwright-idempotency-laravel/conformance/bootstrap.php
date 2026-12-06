<?php

declare(strict_types=1);

// Makes the Laravel conformance app: an Orchestra Testbench application with the provider of
// the package and the conformance provider. setup.php and public/index.php use it.

use Formwright\Idempotency\Laravel\Conformance\ConformanceServiceProvider;
use Formwright\Idempotency\Laravel\IdempotencyServiceProvider;
use Orchestra\Testbench\Foundation\Application;

require __DIR__.'/../vendor/autoload.php';
require_once __DIR__.'/../../conformance/ConformanceHandler.php';

return Application::create(options: [
    'load_environment_variables' => false,
    'extra' => [
        'providers' => [IdempotencyServiceProvider::class, ConformanceServiceProvider::class],
        'dont-discover' => ['*'],
    ],
]);
