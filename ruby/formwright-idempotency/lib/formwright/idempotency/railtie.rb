# frozen_string_literal: true

require "rails/railtie"
require "formwright/idempotency"

module Formwright
  module Idempotency
    # Adds the middleware to a Rails app. Set the store in config/application.rb:
    #
    #   config.idempotency.store = Formwright::Idempotency::ActiveRecordStore.new
    #   config.idempotency.required = ["/payments"]
    #
    # The Railtie adds the middleware at the end of the middleware stack, after the session and
    # Warden, so the default scope is the id of the Warden user. A store of +false+ turns the
    # Railtie off, for example when the app adds the middleware itself.
    class Railtie < ::Rails::Railtie
      config.idempotency = ActiveSupport::OrderedOptions.new
      config.idempotency.store = nil
      config.idempotency.scope = nil
      config.idempotency.methods = DEFAULTS[:methods]
      config.idempotency.required = false
      config.idempotency.ttl = DEFAULTS[:ttl]
      config.idempotency.lock_timeout = DEFAULTS[:lock_timeout]
      config.idempotency.save_server_errors = false
      config.idempotency.max_body_bytes = DEFAULTS[:max_body_bytes]
      config.idempotency.max_response_bytes = DEFAULTS[:max_response_bytes]
      config.idempotency.save_headers = []
      config.idempotency.on_event = nil

      # The options names of the middleware. "methods" is also a method of each object, so the
      # Railtie reads each option with [].
      OPTIONS = %i[store scope methods required ttl lock_timeout save_server_errors max_body_bytes
                   max_response_bytes save_headers on_event].freeze

      initializer "formwright_idempotency.controller" do
        ActiveSupport.on_load(:action_controller) { include Formwright::Idempotency::Controller }
      end

      # After config/initializers, so an initializer can set the options.
      initializer "formwright_idempotency.middleware", after: :load_config_initializers do |app|
        arguments = Railtie.middleware_arguments(app.config.idempotency, Rails.logger)
        app.config.middleware.use(Middleware, **arguments) if arguments
      end

      # The keyword arguments of the middleware, from config.idempotency.
      #
      # @param settings [ActiveSupport::OrderedOptions] config.idempotency
      # @param logger [Logger] the Rails logger: the default on_event writes to it
      # @return [Hash, nil] nil when the store is not set (a warning) or false (no warning)
      def self.middleware_arguments(settings, logger)
        store = settings[:store]
        if store.nil?
          logger&.warn("[idempotency] config.idempotency.store is not set, so the app has no idempotency middleware.")
          return nil
        end
        return nil if store == false

        arguments = OPTIONS.to_h { |name| [name, settings[name]] }
        arguments[:on_event] ||= Events.logger(logger) if logger
        arguments.compact
      end
    end
  end
end
