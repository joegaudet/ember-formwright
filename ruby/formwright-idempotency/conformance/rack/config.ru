# frozen_string_literal: true

# The conformance app on plain Rack, for `pnpm conformance --server rack`:
#
#   FW_IDEM_PROFILE=default bundle exec puma --bind tcp://127.0.0.1:4312 conformance/rack/config.ru

require_relative "../conformance"

use Formwright::Idempotency::Middleware, store: Conformance.store, scope: Conformance::USER, **Conformance.profile
run Conformance::RackApp.new
