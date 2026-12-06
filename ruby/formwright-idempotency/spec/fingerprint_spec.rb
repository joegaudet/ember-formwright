# frozen_string_literal: true

require "spec_helper"
require "digest"

# The fingerprint of a big body. fingerprint.json of the protocol has the rules; these examples
# check the size and the cost.
RSpec.describe "Formwright::Idempotency.fingerprint of a big body" do
  idempotency = Formwright::Idempotency

  let(:boundary) { "fw-spec-#{'b' * 24}" }

  def multipart(boundary, *parts)
    body = parts.map { |part| "--#{boundary}\r\n".b + part.b + "\r\n".b }.join
    body + "--#{boundary}--\r\n".b
  end

  def expected(target, *parts)
    canonical = "multipart/form-data\n" + parts.map { |part| "#{Digest::SHA256.hexdigest(part)}\n" }.join
    Digest::SHA256.hexdigest("POST\n#{target}\n#{canonical}")
  end

  it "a part that is bigger than one read has the digest of all its bytes" do
    big = "Content-Disposition: form-data; name=\"file\"\r\n\r\n".b + Random.bytes(300_000)
    small = "Content-Disposition: form-data; name=\"note\"\r\n\r\nFW-2".b
    body = multipart(boundary, big, small)
    actual = idempotency.fingerprint(request_method: "POST", target: "/uploads", body: body,
                                     content_type: "multipart/form-data; boundary=#{boundary}")
    expect(actual).to eq(expected("/uploads", big, small))
  end

  it "the fingerprint of a 10 MiB multipart body does not copy the body" do
    body = multipart(boundary, "Content-Disposition: form-data; name=\"file\"\r\n\r\n".b + Random.bytes(10 * 1024 * 1024))
    content_type = "multipart/form-data; boundary=#{boundary}"
    idempotency.fingerprint(request_method: "POST", target: "/uploads", body: body, content_type: content_type)
    GC.start
    GC.disable
    before = GC.stat(:malloc_increase_bytes)
    idempotency.fingerprint(request_method: "POST", target: "/uploads", body: body, content_type: content_type)
    allocated = GC.stat(:malloc_increase_bytes) - before
    GC.enable
    expect(allocated).to be < 1024 * 1024
  end
end
