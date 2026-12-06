# frozen_string_literal: true

require "spec_helper"
require "tmpdir"

RSpec.describe "rails generate formwright:idempotency:install" do
  it "is the name of the install generator" do
    require "rails/generators"
    generator = Rails::Generators.find_by_namespace("formwright:idempotency:install")
    expect(generator.name).to eq("Formwright::Idempotency::Generators::InstallGenerator")
  end

  it "writes one timestamped migration of the idempotency_records table" do
    Dir.mktmpdir("fw-idem-generator") do |folder|
      path = Schema.generate(folder)
      expect(File.basename(path)).to match(/\A\d{14}_create_idempotency_records\.rb\z/)
      source = File.read(path)
      expect(source).to include("class CreateIdempotencyRecords < ActiveRecord::Migration[#{ActiveRecord::Migration.current_version}]")
      expect(source).to include("create_table :idempotency_records, id: false")
    end
  end
end
