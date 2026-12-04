#!/bin/sh
# The steps of one lane, in the container of php/lane/docker.sh. For each package: `composer
# update` on the versions of the lane, the check of the versions, the Pest tests, then the
# conformance apps of the package. The CI job runs the same commands.
#
#   sh php/lane/steps.sh newest|previous [core] [laravel] [symfony]
#
# It removes each vendor/ folder after its package, so a lane needs the disk of one folder only.
# Set KEEP_VENDOR=1 to keep them.
set -eu

lane="$1"
shift
[ $# -gt 0 ] || set -- core laravel symfony
version() {
  php -r 'echo json_decode(file_get_contents("protocol/support.json"), true)["languages"]["php"]["lanes"][$argv[1]][$argv[2]];' "$lane" "$1"
}
laravel="$(version laravel)"
# symfony/flex keeps each Symfony component on the version of the lane.
SYMFONY_REQUIRE="$(version symfony).*"
export SYMFONY_REQUIRE
composer global config --no-plugins allow-plugins.symfony/flex true
composer global require --no-interaction --no-progress --no-scripts --no-plugins symfony/flex

for package in "$@"; do
  case "$package" in
    core) dir=php/formwright-idempotency ;;
    laravel) dir=php/formwright-idempotency-laravel ;;
    symfony) dir=php/formwright-idempotency-symfony ;;
    *)
      echo "No package $package: use core, laravel or symfony." >&2
      exit 2
      ;;
  esac
  [ -n "${KEEP_VENDOR:-}" ] || trap 'rm -rf "$dir/vendor"' EXIT
  # A vendor/ folder with no git history stops `composer update`, and the lane changes most
  # versions, so each lane installs from the start.
  rm -rf "$dir/vendor"
  if [ "$package" = laravel ]; then
    composer update --no-interaction --no-progress --working-dir="$dir" \
      --with "laravel/framework:^$laravel.0"
  else
    composer update --no-interaction --no-progress --working-dir="$dir"
  fi
  # Composer clones a package with git when it cannot download its zip. The git history is not
  # necessary, and it is large.
  find "$dir/vendor" -name .git -type d -prune -exec rm -rf {} +
  php php/lane/check.php "$lane" "$dir"
  (cd "$dir" && vendor/bin/pest)
  if [ "$package" != core ]; then
    node packages/idempotency-conformance/src/cli.ts \
      --server "$package" --server "$package-redis" --server "$package-sql"
  fi
  [ -n "${KEEP_VENDOR:-}" ] || rm -rf "$dir/vendor"
done
