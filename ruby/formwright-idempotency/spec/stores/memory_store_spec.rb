# frozen_string_literal: true

require "spec_helper"

RSpec.describe Formwright::Idempotency::MemoryStore do
  let(:clock) { FakeClock.new }
  let(:store) { described_class.new(now: clock) }

  def advance(seconds) = clock.advance(seconds)

  it_behaves_like "an idempotency store", exact_clock: true

  it "drops expired records" do
    10.times { |i| store.claim("k#{i}", "fp", 1) }
    expect(store.size).to eq(10)
    clock.advance(60)
    store.claim("fresh", "fp", 1)
    expect(store.size).to eq(1)
  end

  it "keeps a copy of the saved body" do
    token = store.claim("k", "fp", 60).token
    body = +"abc"
    store.complete("k", token, Formwright::Idempotency::SavedResponse.new(status: 200, headers: [], body: body), 60)
    body.replace("xyz")
    expect(store.claim("k", "fp", 60).response.body).to eq("abc")
  end

  it "uses the monotonic clock by default" do
    store = described_class.new
    expect(store.claim("k", "fp", 0.05).outcome).to eq(:claimed)
    sleep 0.1
    expect(store.claim("k", "fp", 60).outcome).to eq(:claimed)
  end
end
