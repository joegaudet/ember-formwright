# frozen_string_literal: true

require "json"
require "base64"
require "formwright/idempotency"

# The shared vectors of the protocol, read from the repository with no copy (NFR-1 of the
# protocol page).
VECTORS = File.expand_path("../../../protocol/vectors", __dir__)

def load_vectors(name)
  JSON.parse(File.read(File.join(VECTORS, "#{name}.json"), encoding: Encoding::UTF_8))
end

Dir[File.join(__dir__, "support", "**", "*.rb")].each { |file| require file }

RSpec.configure do |config|
  config.disable_monkey_patching!
  config.expect_with(:rspec) { |c| c.syntax = :expect }
  config.order = :defined
  # The Redis specs run when FW_IDEM_REDIS_URL is set, and the Postgres specs when
  # FW_IDEM_POSTGRES_URL is set.
  config.filter_run_excluding redis: true unless ENV["FW_IDEM_REDIS_URL"]
  config.filter_run_excluding postgres: true unless ENV["FW_IDEM_POSTGRES_URL"]
end
