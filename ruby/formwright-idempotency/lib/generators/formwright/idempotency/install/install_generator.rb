# frozen_string_literal: true

require "rails/generators"
require "rails/generators/active_record"

module Formwright
  module Idempotency
    module Generators
      # rails generate formwright:idempotency:install
      #
      # Writes the migration of the idempotency_records table, the table of
      # Formwright::Idempotency::ActiveRecordStore.
      class InstallGenerator < ::Rails::Generators::Base
        include ::ActiveRecord::Generators::Migration

        namespace "formwright:idempotency:install"
        source_root File.expand_path("templates", __dir__)
        desc "Writes the migration of the idempotency_records table of Formwright::Idempotency::ActiveRecordStore."

        def create_migration_file
          migration_template "create_idempotency_records.rb.tt",
                             File.join(db_migrate_path, "create_idempotency_records.rb")
        end

        private

        def migration_version
          "[#{::ActiveRecord::Migration.current_version}]"
        end
      end
    end
  end
end
