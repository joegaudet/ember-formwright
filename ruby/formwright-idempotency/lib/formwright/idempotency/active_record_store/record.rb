# frozen_string_literal: true

module Formwright
  module Idempotency
    class ActiveRecordStore
      # The default model of the store: the idempotency_records table on the connection of
      # ActiveRecord::Base. The store loads it at the first call, after the app has booted.
      class Record < ::ActiveRecord::Base
        self.table_name = "idempotency_records"
        self.primary_key = "store_key"
      end
    end
  end
end
