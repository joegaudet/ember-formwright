# frozen_string_literal: true

# The gems of the specs, the conformance apps and the benchmark. The Gemfile and each lane
# Gemfile in this folder load this file with eval_gemfile. A lane Gemfile adds Rails and Rack.
group :development, :test do
  gem "pg", "~> 1.6"
  gem "puma", ">= 6.4"
  gem "rack-test", "~> 2.2"
  gem "redis", ">= 5.0"
  gem "rspec", "~> 3.13"
  gem "sqlite3", ">= 2.1"
end
