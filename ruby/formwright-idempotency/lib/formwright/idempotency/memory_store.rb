# frozen_string_literal: true

require "securerandom"

module Formwright
  module Idempotency
    # A store in the memory of one process, safe for each thread of a threaded server such as
    # Puma. A server that forks workers does not share it: use {RedisStore} or
    # {ActiveRecordStore} there.
    class MemoryStore
      Entry = Data.define(:state, :fingerprint, :token, :response, :expires)
      private_constant :Entry

      SWEEP_EVERY = 1_000

      # @param now [#call, nil] the clock in milliseconds; tests give a fake one. The default is
      #   the monotonic clock of the process.
      def initialize(now: nil)
        @now = now || -> { Process.clock_gettime(Process::CLOCK_MONOTONIC, :millisecond) }
        @records = {}
        @lock = Mutex.new
        @last_sweep = @now.call
      end

      # @return [Integer] the number of records, including the expired ones that a sweep did not
      #   drop yet
      def size
        @lock.synchronize { @records.size }
      end

      # (see Store)
      def claim(store_key, fingerprint, lock_timeout)
        @lock.synchronize do
          now = @now.call
          sweep(now)
          entry = @records[store_key]
          if entry && entry.expires >= now
            next Claim.in_flight(entry.fingerprint) if entry.state == :in_flight

            next Claim.completed(entry.fingerprint, entry.response)
          end
          token = SecureRandom.hex(16)
          @records[store_key] = Entry.new(state: :in_flight, fingerprint: fingerprint, token: token, response: nil,
                                          expires: now + Store.milliseconds(lock_timeout))
          Claim.claimed(token)
        end
      end

      # (see Store)
      def complete(store_key, token, response, ttl)
        copy = SavedResponse.new(
          status: response.status,
          headers: response.headers.map { |name, value| [name.dup.freeze, value.dup.freeze].freeze }.freeze,
          body: response.body.b.freeze
        )
        @lock.synchronize do
          entry = @records[store_key]
          if entry&.state == :in_flight && entry.token == token
            @records[store_key] = entry.with(state: :completed, token: nil, response: copy,
                                             expires: @now.call + Store.milliseconds(ttl))
          end
        end
        nil
      end

      # (see Store)
      def release(store_key, token)
        @lock.synchronize do
          entry = @records[store_key]
          @records.delete(store_key) if entry&.state == :in_flight && entry.token == token
        end
        nil
      end

      private

      def sweep(now)
        return if now - @last_sweep < SWEEP_EVERY

        @last_sweep = now
        @records.delete_if { |_key, entry| entry.expires < now }
      end
    end
  end
end
