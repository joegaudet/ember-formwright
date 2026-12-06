# frozen_string_literal: true

module Formwright
  module Idempotency
    # What the middleware did with one request (FR-9 of the protocol page). +on_event+ gets it.
    #
    # - +type+: "claimed", "saved", "released", "replayed", "in-progress", "key-reused",
    #   "missing-key", "invalid-key", "too-large" or "anonymous-scope".
    # - +request_method+ and +path+: the request.
    # - +store_key+: the hashed store key, when the request had a valid key and a body under the
    #   limit; else nil.
    # - +duration+: the time from the start of the request in the middleware, in milliseconds.
    Event = Data.define(:type, :request_method, :path, :store_key, :duration)

    # The default +on_event+ handlers.
    module Events
      # The text of the two events that need an action.
      WARNINGS = {
        "too-large" => "the body is over max_body_bytes, so the request has no protection.",
        "anonymous-scope" => "a required route has the anonymous scope, so all anonymous clients share " \
                             "its keys. Set the scope option."
      }.freeze

      # With no logger: a warning on standard error for too-large and anonymous-scope, and
      # nothing for the other events (DEC-4 of the protocol page).
      WARN = lambda do |event|
        text = WARNINGS[event.type]
        Kernel.warn("[idempotency] #{event.request_method} #{event.path}: #{text}") if text
      end

      # With a logger, for example Rails.logger: one debug line for each event, and a warning
      # for too-large and anonymous-scope.
      #
      # @param logger [Logger]
      # @return [Proc]
      def self.logger(logger)
        lambda do |event|
          text = WARNINGS[event.type]
          if text
            logger.warn("[idempotency] #{event.request_method} #{event.path}: #{text}")
          else
            logger.debug { line(event) }
          end
        end
      end

      # @param event [Event]
      # @return [String] the debug line of an event
      def self.line(event)
        key = event.store_key ? " #{event.store_key}" : ""
        format("[idempotency] %<type>s %<method>s %<path>s%<key>s (%<ms>.2f ms)",
               type: event.type, method: event.request_method, path: event.path, key: key, ms: event.duration)
      end
    end
  end
end
