# frozen_string_literal: true

require "securerandom"

# A clock for the stores that take one: epoch milliseconds that a test moves.
class FakeClock
  def initialize(start = 1_000_000)
    @now = start
  end

  def call = @now

  def advance(seconds)
    @now += (seconds * 1000).round
  end
end

# The store contract (FR-8 of the protocol page), the same cases for each store. The example
# group gives `store`, and `advance(seconds)`, which moves the clock of the store (or waits).
# With exact_clock: true, the group also checks the expiry time to the millisecond.
RSpec.shared_examples "an idempotency store" do |exact_clock: false|
  idempotency = Formwright::Idempotency

  let(:key) { SecureRandom.hex(32) }
  let(:response) do
    idempotency::SavedResponse.new(
      status: 201,
      headers: [%w[content-type application/json], %w[location /orders/41], %w[link </a>], %w[link </b>]],
      body: (0..255).map(&:chr).join.b + '{"id":41}'.b
    )
  end

  def claimed_token(claim)
    expect(claim.outcome).to eq(:claimed)
    claim.token
  end

  it "the first claim wins, and a second claim sees the record in flight" do
    expect(store.claim(key, "fp", 60).outcome).to eq(:claimed)
    expect(store.claim(key, "other", 60)).to eq(idempotency::Claim.in_flight("fp"))
  end

  it "each claim gets a new token" do
    other = SecureRandom.hex(32)
    expect(store.claim(key, "fp", 60).token).not_to eq(store.claim(other, "fp", 60).token)
  end

  it "a completed record gives its response, with each byte and each header in order, and its fingerprint" do
    token = claimed_token(store.claim(key, "fp", 60))
    store.complete(key, token, response, 86_400)
    expect(store.claim(key, "other", 60)).to eq(idempotency::Claim.completed("fp", response))
  end

  it "a completed record with an empty body" do
    token = claimed_token(store.claim(key, "fp", 60))
    store.complete(key, token, response.with(body: "".b, headers: []), 86_400)
    expect(store.claim(key, "fp", 60).response).to eq(response.with(body: "".b, headers: []))
  end

  it "a release lets the next request claim the key" do
    token = claimed_token(store.claim(key, "fp", 60))
    store.release(key, token)
    expect(store.claim(key, "fp", 60).outcome).to eq(:claimed)
  end

  it "a release of a completed record changes nothing" do
    token = claimed_token(store.claim(key, "fp", 60))
    store.complete(key, token, response, 86_400)
    store.release(key, token)
    expect(store.claim(key, "fp", 60).outcome).to eq(:completed)
  end

  it "a lock expires after the lock timeout" do
    claimed_token(store.claim(key, "fp", 0.2))
    advance(0.4)
    expect(store.claim(key, "fp", 60).outcome).to eq(:claimed)
  end

  it "a record expires after the ttl" do
    token = claimed_token(store.claim(key, "fp", 60))
    store.complete(key, token, response, 0.2)
    expect(store.claim(key, "fp", 60).outcome).to eq(:completed)
    advance(0.4)
    expect(store.claim(key, "fp", 60).outcome).to eq(:claimed)
  end

  it "an old token cannot complete or release a newer claim" do
    old = claimed_token(store.claim(key, "fp", 0.2))
    advance(0.4)
    claimed_token(store.claim(key, "new", 60))
    store.complete(key, old, response, 86_400)
    store.release(key, old)
    expect(store.claim(key, "fp", 60)).to eq(idempotency::Claim.in_flight("new"))
  end

  it "an unknown token changes nothing" do
    claimed_token(store.claim(key, "fp", 60))
    store.complete(key, "not-the-token", response, 86_400)
    store.release(key, "not-the-token")
    expect(store.claim(key, "fp", 60)).to eq(idempotency::Claim.in_flight("fp"))
  end

  it "50 concurrent claims of one key give exactly one claimed" do
    gate = Thread::Queue.new
    threads = Array.new(50) do
      Thread.new do
        gate.pop
        store.claim(key, "fp", 60).outcome
      end
    end
    50.times { gate << :go }
    expect(threads.map(&:value).tally).to eq(claimed: 1, in_flight: 49)
  end

  if exact_clock
    it "a lock is live until its expiry time, and that time included" do
      claimed_token(store.claim(key, "fp", 60))
      advance(60)
      expect(store.claim(key, "fp", 60).outcome).to eq(:in_flight)
      advance(0.001)
      expect(store.claim(key, "fp", 60).outcome).to eq(:claimed)
    end

    it "a record is live until its ttl, and that time included" do
      token = claimed_token(store.claim(key, "fp", 60))
      store.complete(key, token, response, 86_400)
      advance(86_400)
      expect(store.claim(key, "fp", 60).outcome).to eq(:completed)
      advance(0.001)
      expect(store.claim(key, "fp", 60).outcome).to eq(:claimed)
    end
  end
end
