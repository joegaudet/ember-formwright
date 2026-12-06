# frozen_string_literal: true

require "rack"
require "stringio"

module Formwright
  module Idempotency
    # A Rack middleware that runs each POST and PATCH with an Idempotency-Key one time, and
    # replays the saved response for a retry. It works in each Rack app: Rails, Sinatra, Hanami,
    # Roda or a plain Rack app.
    #
    #   use Formwright::Idempotency::Middleware,
    #       store: Formwright::Idempotency::RedisStore.new(Redis.new),
    #       required: ["/payments"]
    #
    # The middleware reads the raw request body to make the fingerprint, then gives the handler
    # the same bytes in +rack.input+. Put it after the middleware that sets the user, for
    # example Warden, so that the default scope finds the user.
    class Middleware
      # The env key of the engine, for {Controller}.
      ENGINE = "formwright.idempotency.engine"
      # The env key of the reason why a request has no protection: +:method+, +:missing_key+ or
      # +:too_large+.
      PASS_REASON = "formwright.idempotency.pass"

      # The default principal: the id of the Warden user, as Devise sets it.
      WARDEN_USER = lambda do |request|
        user = request.env["warden"]&.user
        user.respond_to?(:id) ? user.id : user
      end

      RACK_INPUT = "rack.input"
      MULTIPLE_VALUES = defined?(::Rack::Headers) ? :array : :lines
      private_constant :RACK_INPUT, :MULTIPLE_VALUES

      # @return [Engine]
      attr_reader :engine

      # @param app [#call] the next Rack app
      # @param store [#claim, #complete, #release] the place that keeps the records (required)
      # @param scope [#call, nil] gets the Rack::Request and gives the principal, for example the
      #   id of the user. With no value, the scope is a hash of the Authorization header, else
      #   anonymous. The default is {WARDEN_USER}.
      # @param logger [Logger, nil] gets a debug line for each event; with no logger and no
      #   on_event, the middleware warns on standard error for too-large and anonymous-scope only
      # @param on_event [#call, nil] gets each {Event}, in place of the default
      # @param options [Hash] the options of {Engine#initialize}: methods, required, ttl,
      #   lock_timeout, save_server_errors, max_body_bytes, max_response_bytes and save_headers
      def initialize(app, store:, scope: nil, logger: nil, on_event: nil, **options)
        @app = app
        @scope = scope || WARDEN_USER
        @engine = Engine.new(store: store, on_event: on_event || (logger ? Events.logger(logger) : Events::WARN),
                             **options)
      end

      # @param env [Hash] the Rack env
      # @return [Array] the Rack response
      def call(env)
        # A second middleware in the same stack would claim the record again and answer 409.
        other = env[ENGINE]
        return @app.call(env) if other && !other.equal?(@engine)

        env[ENGINE] = @engine
        path = "#{env['SCRIPT_NAME']}#{env['PATH_INFO']}"
        query = env["QUERY_STRING"].to_s
        result = @engine.begin(
          request_method: env["REQUEST_METHOD"], path: path, target: query.empty? ? path : "#{path}?#{query}",
          key: env["HTTP_IDEMPOTENCY_KEY"], content_type: env["CONTENT_TYPE"],
          content_length: content_length(env["CONTENT_LENGTH"]),
          scope: -> { Idempotency.default_scope(@scope.call(::Rack::Request.new(env)), env["HTTP_AUTHORIZATION"]) },
          body: -> { read_body(env) }
        )
        case result.action
        when :pass
          env[PASS_REASON] = result.reason
          @app.call(env)
        when :respond then Middleware.to_rack(result.response)
        else proceed(env, result.ticket)
        end
      end

      # A Rack response from a saved response or a problem.
      #
      # @param saved [SavedResponse]
      # @return [Array] status, headers and body
      def self.to_rack(saved)
        headers = {}
        saved.headers.each do |name, value|
          existing = headers[name]
          headers[name] =
            if existing.nil? then value
            elsif MULTIPLE_VALUES == :array then [*existing, value]
            else "#{existing}\n#{value}"
            end
        end
        no_body = saved.body.empty? || ::Rack::Utils::STATUS_WITH_NO_ENTITY_BODY.key?(saved.status)
        [saved.status, headers, no_body ? [] : [saved.body]]
      end

      private

      # Each exception releases the record, also one that is not a StandardError (for example a
      # request timeout), then goes on to the server.
      def proceed(env, ticket)
        status, headers, body = @app.call(env)
      rescue Exception
        @engine.abort(ticket)
        raise
      else
        keep(ticket, status.to_i, headers, body)
      end

      # Saves the response, then returns it. The record is complete before the server writes the
      # response, so a retry right after it gets the replay.
      def keep(ticket, status, headers, body)
        pairs = header_pairs(headers)
        limit = @engine.max_response_bytes
        if body.respond_to?(:to_ary)
          chunks = body.to_ary
          finish(ticket, status, pairs, join(chunks, limit))
          return [status, headers, ::Rack::BodyProxy.new(chunks) { body.close if body.respond_to?(:close) }]
        end
        if body.respond_to?(:to_path) && File.file?(body.to_path)
          size = File.size(body.to_path)
          finish(ticket, status, pairs, size <= limit ? File.binread(body.to_path) : "".b)
          return [status, headers, body]
        end
        length = content_length(pairs.find { |name, _| name.casecmp?("content-length") }&.last)
        if (length && length > limit) || !body.respond_to?(:each)
          # A streaming body, or a body over the limit: the record keeps an empty body.
          finish(ticket, status, pairs, "".b)
          return [status, headers, body]
        end
        [status, headers, RecordingBody.new(body, limit) { |bytes| bytes ? finish(ticket, status, pairs, bytes) : @engine.abort(ticket) }]
      end

      def finish(ticket, status, pairs, bytes)
        @engine.finish(ticket, SavedResponse.new(status: status, headers: pairs, body: bytes))
      end

      def join(chunks, limit)
        return "".b if chunks.sum(&:bytesize) > limit

        chunks.each_with_object(String.new(encoding: Encoding::BINARY)) { |chunk, out| out << chunk.b }
      end

      def header_pairs(headers)
        headers.each_with_object([]) do |(name, value), out|
          values = value.is_a?(Array) ? value : value.to_s.split("\n", -1)
          values.each { |one| out << [name.to_s, one.to_s] }
        end
      end

      def content_length(value)
        Integer(value, 10) if value && value.to_s.match?(/\A\d+\z/)
      end

      # Reads the body up to one byte over the limit, then gives the app the full body again.
      def read_body(env)
        input = env[RACK_INPUT]
        return "".b if input.nil?

        limit = @engine.max_body_bytes + 1
        bytes = input.read(limit) || "".b
        # read(length) of an IO gives a binary string. Another input can give another encoding,
        # and the handler must get binary bytes.
        bytes = bytes.b unless bytes.encoding == Encoding::BINARY
        if bytes.bytesize < limit
          env[RACK_INPUT] = StringIO.new(bytes)
        elsif input.respond_to?(:rewind)
          input.rewind
        else
          env[RACK_INPUT] = PrefixedInput.new(bytes, input)
        end
        bytes
      end

      # A response body with +each+ and no +to_ary+: the record is saved when the server has
      # read each chunk, and released when the body raises.
      class RecordingBody
        def initialize(body, limit, &done)
          @body = body
          @limit = limit
          @done = done
          @buffer = String.new(encoding: Encoding::BINARY)
        end

        def each
          @body.each do |chunk|
            if @buffer && @buffer.bytesize + chunk.bytesize <= @limit
              @buffer << chunk.b
            else
              @buffer = nil
            end
            yield chunk
          end
          done(@buffer || "".b)
        rescue Exception
          # Release the record, then raise the exception again.
          done(nil)
          raise
        end

        def close
          @body.close if @body.respond_to?(:close)
        ensure
          done("".b)
        end

        private

        def done(bytes)
          return if @finished

          @finished = true
          @done.call(bytes)
        end
      end

      # A request body that gives a prefix that the middleware read, then the rest of the input.
      # The middleware uses it for an input that cannot rewind.
      class PrefixedInput
        def initialize(prefix, rest)
          @prefix = StringIO.new(prefix)
          @rest = rest
        end

        def read(length = nil, buffer = nil)
          data =
            if length.nil?
              @prefix.read + @rest.read.to_s.b
            else
              chunk = @prefix.read(length) || "".b
              chunk << @rest.read(length - chunk.bytesize).to_s.b if chunk.bytesize < length
              chunk.empty? && length.positive? ? nil : chunk
            end
          return data unless buffer

          buffer.replace(data.to_s)
          data && buffer
        end

        def gets
          line = @prefix.gets
          return @rest.gets if line.nil?
          return line if line.end_with?("\n")

          rest = @rest.gets
          rest ? line + rest : line
        end

        def each
          while (line = gets)
            yield line
          end
        end

        def close
          @rest.close if @rest.respond_to?(:close)
        end
      end
    end
  end
end
