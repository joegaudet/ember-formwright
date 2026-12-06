# frozen_string_literal: true

require_relative "idempotency/version"

module Formwright
  # Idempotent POST and PATCH with the Idempotency-Key header, for Rack and Rails. The rules
  # are the Formwright Idempotency Protocol (docs/prd/2026-12-04-idempotency-protocol), and
  # the shared vectors in protocol/vectors test them.
  module Idempotency
    # The version of the Idempotency Protocol that this engine follows (protocol/VERSION).
    PROTOCOL_VERSION = 1

    autoload :MemoryStore, "formwright/idempotency/memory_store"
    autoload :RedisStore, "formwright/idempotency/redis_store"
    autoload :ActiveRecordStore, "formwright/idempotency/active_record_store"
    autoload :Middleware, "formwright/idempotency/middleware"
    autoload :Controller, "formwright/idempotency/controller"
  end
end

require_relative "idempotency/key"
require_relative "idempotency/fingerprint"
require_relative "idempotency/response"
require_relative "idempotency/store"
require_relative "idempotency/problems"
require_relative "idempotency/events"
require_relative "idempotency/engine"
require_relative "idempotency/railtie" if defined?(Rails::Railtie)
