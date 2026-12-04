# frozen_string_literal: true

# The conformance app on Rails, for `pnpm conformance --server rails` (and rails-redis and
# rails-sql). It is one file, with the settings that an app puts in config/application.rb.
#
#   FW_IDEM_PROFILE=default RAILS_ENV=production \
#     bundle exec puma --bind tcp://127.0.0.1:4311 --threads 16:16 conformance/rails/config.ru

require "rails"
require "action_controller/railtie"
require "active_record/railtie" if ENV["FW_IDEM_STORE"] == "sql"
require "formwright/idempotency"
require "formwright/idempotency/railtie"
require_relative "../conformance"

module ConformanceRails
  # The Rails app. The idempotency settings are the same as in config/application.rb.
  class Application < Rails::Application
    config.load_defaults Rails::VERSION::STRING.to_f
    config.root = __dir__
    config.api_only = true
    config.eager_load = true
    config.secret_key_base = SecureRandom.hex(64)
    config.logger = ActiveSupport::Logger.new($stdout)
    config.log_level = :warn
    config.action_dispatch.show_exceptions = :all
    # The handler sets X-Request-Id, as the app of each language does.
    config.middleware.delete ActionDispatch::RequestId

    config.idempotency.store = Conformance.store
    config.idempotency.scope = Conformance::USER
    Conformance.profile.each { |name, value| config.idempotency[name] = value }
  end
end

ConformanceRails::Application.initialize!

if ENV["FW_IDEM_STORE"] == "sql"
  # Make the table with the migration of `rails generate formwright:idempotency:install`.
  require "tmpdir"
  require "generators/formwright/idempotency/install/install_generator"
  unless ActiveRecord::Base.connection_pool.with_connection { |connection| connection.table_exists?(:idempotency_records) }
    Dir.mktmpdir("fw-idem-conformance") do |folder|
      Formwright::Idempotency::Generators::InstallGenerator.start(["--quiet"], destination_root: folder)
      load Dir[File.join(folder, "db/migrate/*_create_idempotency_records.rb")].fetch(0)
    end
    ActiveRecord::Migration.verbose = false
    ActiveRecord::Base.connection_pool.with_connection { |connection| CreateIdempotencyRecords.new.exec_migration(connection, :up) }
  end
  Rails.application.config.idempotency[:store].delete_expired
end

# The routes of the contract (FR-10).
class ConformanceController < ActionController::API
  # The handler reads the raw body. It does not parse it.
  wrap_parameters false

  def health
    render plain: "ok"
  end

  def count
    render json: Conformance.count_json(request.query_string)
  end

  def handle
    status, headers, json = Conformance.answer(request.request_method, request.path, request.raw_post.to_s.b,
                                               ->(name) { request.headers[name] })
    headers.each { |name, value| response.headers[name] = value }
    render body: json, status: status, content_type: "application/json"
  end
end

Rails.application.routes.draw do
  get "/_conformance/health", to: "conformance#health"
  get "/_conformance/count", to: "conformance#count"
  match "/", to: "conformance#handle", via: :all
  match "*path", to: "conformance#handle", via: :all, format: false
end
