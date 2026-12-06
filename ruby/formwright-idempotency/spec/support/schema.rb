# frozen_string_literal: true

require "tmpdir"

# The idempotency_records table, made by the migration that the install generator writes. So
# the store specs test the migration too.
module Schema
  module_function

  # @return [String] the path of the migration that the generator wrote in a new folder
  def generate(destination = Dir.mktmpdir("fw-idem-generator"))
    require "generators/formwright/idempotency/install/install_generator"
    Formwright::Idempotency::Generators::InstallGenerator.start(["--quiet"], destination_root: destination)
    Dir[File.join(destination, "db/migrate/*_create_idempotency_records.rb")].fetch(0)
  end

  # @return [Class] the migration class of the generated file
  def migration
    @migration ||= begin
      load generate
      Object.const_get(:CreateIdempotencyRecords)
    end
  end

  # Drops the table and makes it again on the connection of a model.
  def create(model)
    ActiveRecord::Migration.verbose = false
    model.connection_pool.with_connection do |connection|
      connection.drop_table(:idempotency_records, if_exists: true)
      migration.new.exec_migration(connection, :up)
    end
  end
end
