<?php

// Checks that PHP and the Composer installs of the PHP packages have the versions of one lane of
// protocol/support.json. Composer and symfony/flex can keep an older version when a constraint
// does not allow the version of the lane. This check makes that an error.
//
//   php php/lane/check.php <lane> [<package folder>...]
//
// With no folder, it checks the three packages. Run it from the root of the repository, after
// `composer update` in each package (php/CI.md).

declare(strict_types=1);

$root = dirname(__DIR__, 2);
$lane = $argv[1] ?? '';
$folders = array_slice($argv, 2) ?: [
    'php/formwright-idempotency',
    'php/formwright-idempotency-laravel',
    'php/formwright-idempotency-symfony',
];

$support = json_decode((string) file_get_contents("{$root}/protocol/support.json"), true, flags: JSON_THROW_ON_ERROR);
$versions = $support['languages']['php']['lanes'][$lane] ?? null;
if (! is_array($versions)) {
    fwrite(STDERR, "Usage: php php/lane/check.php newest|previous [<package folder>...]\n");
    exit(2);
}

// The packages that each folder must have, so the check cannot pass on an empty install.
$frameworks = [
    'php/formwright-idempotency' => 'symfony/http-foundation',
    'php/formwright-idempotency-laravel' => 'laravel/framework',
    'php/formwright-idempotency-symfony' => 'symfony/http-kernel',
];

$problems = [];
$php = PHP_MAJOR_VERSION.'.'.PHP_MINOR_VERSION;
echo "PHP {$php} (lane {$lane}: PHP {$versions['php']})\n";
if ($php !== $versions['php']) {
    $problems[] = "PHP is {$php}, not {$versions['php']}";
}

foreach ($folders as $folder) {
    $file = "{$root}/{$folder}/vendor/composer/installed.json";
    if (! is_file($file)) {
        $problems[] = "{$folder} has no Composer install";

        continue;
    }
    $installed = json_decode((string) file_get_contents($file), true, flags: JSON_THROW_ON_ERROR);
    $found = [];
    foreach ($installed['packages'] as $package) {
        $name = $package['name'];
        $version = ltrim($package['version'], 'v');
        $want = wantedVersion($name, $versions);
        if ($want === null) {
            continue;
        }
        $found[$name] = true;
        $ok = str_starts_with($version, "{$want}.");
        echo sprintf("%s  %s %s%s\n", $folder, $name, $version, $ok ? '' : "  (lane: {$want})");
        if (! $ok) {
            $problems[] = "{$folder}: {$name} is {$version}, not {$want}";
        }
    }
    $framework = $frameworks[$folder] ?? null;
    if ($framework !== null && ! isset($found[$framework])) {
        $problems[] = "{$folder} does not have {$framework}";
    }
}

if ($problems !== []) {
    fwrite(STDERR, "\nThe installs do not have the versions of the lane {$lane}:\n  ".implode("\n  ", $problems)."\n");
    exit(1);
}
echo "\nThe installs have the versions of the lane {$lane}.\n";

/**
 * The version prefix that the lane gives to a package, or null when the lane does not fix it.
 * Each Symfony component has the version of Symfony. The polyfills and the contracts have
 * versions of their own.
 *
 * @param  array<string, string>  $versions
 */
function wantedVersion(string $name, array $versions): ?string
{
    if ($name === 'laravel/framework') {
        return $versions['laravel'];
    }
    if (str_starts_with($name, 'symfony/')
        && ! str_starts_with($name, 'symfony/polyfill-')
        && ! str_ends_with($name, '-contracts')
        && $name !== 'symfony/flex') {
        return $versions['symfony'];
    }

    return null;
}
