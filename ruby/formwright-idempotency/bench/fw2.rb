# frozen_string_literal: true

# FW-2 of the plan: one 10 MiB multipart/form-data POST through the middleware, with a key and
# with no key, on the Rails and the Rack conformance apps (Puma, MemoryStore, default profile).
#
#   bundle exec ruby bench/fw2.rb [requests]
#
# For each app and each mode, the script starts a new server, sends the requests one after the
# other, and reads the peak memory of the server (VmHWM in /proc, so Linux only). Each response
# must give the SHA-256 of the body that the client sent, so the handler got the raw body whole.

require "digest"
require "net/http"
require "securerandom"
require "tmpdir"

module FW2
  ROOT = File.expand_path("..", __dir__)
  APPS = { "rails" => ["conformance/rails/config.ru", 4311], "rack" => ["conformance/rack/config.ru", 4312] }.freeze
  # The body is 10 MiB, the default max_body_bytes, so the middleware protects it.
  SIZE = 10 * 1024 * 1024

  module_function

  def body(boundary)
    head = "--#{boundary}\r\nContent-Disposition: form-data; name=\"note\"\r\n\r\nFW-2\r\n" \
           "--#{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"upload.bin\"\r\n" \
           "Content-Type: application/octet-stream\r\n\r\n"
    tail = "\r\n--#{boundary}--\r\n"
    (head.b + Random.bytes(SIZE - head.bytesize - tail.bytesize) + tail.b).freeze
  end

  def now = Process.clock_gettime(Process::CLOCK_MONOTONIC, :float_millisecond)

  def start(config, port, log)
    env = { "FW_IDEM_PROFILE" => "default", "FW_IDEM_STORE" => "memory", "RAILS_ENV" => "production" }
    pid = Process.spawn(env, "bundle", "exec", "puma", "--bind", "tcp://127.0.0.1:#{port}", "--threads", "16:16",
                        "--environment", "production", config, chdir: ROOT, %i[out err] => log)
    deadline = now + 120_000
    loop do
      return pid if Net::HTTP.get_response(URI("http://127.0.0.1:#{port}/_conformance/health")).code == "200"
    rescue SystemCallError, IOError
      raise "the server did not start:\n#{File.read(log)}" if now > deadline || Process.wait(pid, Process::WNOHANG)

      sleep 0.2
    end
  end

  def stop(pid)
    Process.kill("TERM", pid)
    Process.wait(pid)
  end

  # @return [Integer] VmHWM of the process, in KiB
  def peak_kib(pid)
    File.read("/proc/#{pid}/status")[/^VmHWM:\s+(\d+) kB/, 1].to_i
  end

  def run(app, with_key, requests)
    config, port = APPS.fetch(app)
    boundary = "fw2-#{SecureRandom.hex(16)}"
    payload = body(boundary)
    sha = Digest::SHA256.hexdigest(payload)
    log = File.join(Dir.tmpdir, "fw2-#{app}-#{Process.pid}.log")
    pid = start(config, port, log)
    times = []
    Net::HTTP.start("127.0.0.1", port, read_timeout: 60) do |http|
      requests.times do
        request = Net::HTTP::Post.new("/c/fw2", "Content-Type" => "multipart/form-data; boundary=#{boundary}")
        request["Idempotency-Key"] = %("#{SecureRandom.uuid}") if with_key
        request.body = payload
        started = now
        response = http.request(request)
        times << (now - started)
        raise "#{app}: #{response.code} #{response.body[0, 200]}" unless response.code == "201"
        raise "#{app}: the handler did not get the body whole" unless response.body.include?(%("bodySha256":"#{sha}"))
      end
    end
    { times: times.sort, peak: peak_kib(pid) }
  ensure
    stop(pid) if pid
  end

  def over_http(requests)
    puts "Puma: #{SIZE} bytes of multipart/form-data, #{requests} requests for each mode, a new server for each mode"
    puts format("%-6s %-7s %10s %10s %14s", "app", "key", "p50 ms", "max ms", "peak RSS MiB")
    APPS.each_key do |app|
      results = [false, true].to_h { |with_key| [with_key, run(app, with_key, requests)] }
      results.each do |with_key, result|
        times = result[:times]
        puts format("%-6s %-7s %10.2f %10.2f %14.1f", app, with_key ? "yes" : "no", times[times.size / 2], times.last,
                    result[:peak] / 1024.0)
      end
      added = results[true][:times][requests / 2] - results[false][:times][requests / 2]
      puts format("%-6s added: %.2f ms at p50, %.1f MiB of peak RSS", app, added,
                  (results[true][:peak] - results[false][:peak]) / 1024.0)
    end
  end

  # The same apps in this process, with no HTTP: the time of each request and the bytes that
  # Ruby allocates for it (GC off). The input is a Tempfile, as Puma gives for a big body.
  def in_process(requests)
    ENV["FW_IDEM_PROFILE"] = "default"
    ENV["FW_IDEM_STORE"] = "memory"
    ENV["RAILS_ENV"] = "production"
    rack = ::Rack::Builder.parse_file(File.join(ROOT, APPS.fetch("rack")[0]))
    require File.join(ROOT, "conformance/rails/app")
    apps = { "rails" => Rails.application, "rack" => rack.is_a?(Array) ? rack.first : rack }
    boundary = "fw2-#{SecureRandom.hex(16)}"
    payload = body(boundary)
    puts "In process: #{requests} requests for each mode, the median"
    puts format("%-6s %-7s %10s %16s", "app", "key", "p50 ms", "allocated MiB")
    apps.each do |name, app|
      results = [false, true].to_h do |with_key|
        3.times { call(app, payload, boundary, with_key) }
        samples = Array.new(requests) { call(app, payload, boundary, with_key) }
        [with_key, [with_key, samples.map(&:first).sort[requests / 2], samples.map(&:last).sort[requests / 2]]]
      end
      results.each_value do |with_key, time, bytes|
        puts format("%-6s %-7s %10.2f %16.1f", name, with_key ? "yes" : "no", time, bytes / 1_048_576.0)
      end
      puts format("%-6s added: %.2f ms at p50, %.1f MiB allocated", name, results[true][1] - results[false][1],
                  (results[true][2] - results[false][2]) / 1_048_576.0)
    end
  end

  # @return [Array(Float, Integer)] the time in ms and the bytes allocated
  def call(app, payload, boundary, with_key)
    input = Tempfile.new("fw2", binmode: true)
    input.write(payload)
    input.rewind
    env = ::Rack::MockRequest.env_for("/c/fw2", :method => "POST", "CONTENT_LENGTH" => payload.bytesize.to_s,
                                                "CONTENT_TYPE" => "multipart/form-data; boundary=#{boundary}")
    env["rack.input"] = input
    env["HTTP_IDEMPOTENCY_KEY"] = %("#{SecureRandom.uuid}") if with_key
    GC.start
    GC.disable
    before = GC.stat(:malloc_increase_bytes)
    started = now
    status, _headers, response = app.call(env)
    response.each { |_chunk| nil }
    response.close if response.respond_to?(:close)
    result = [now - started, GC.stat(:malloc_increase_bytes) - before]
    raise "status #{status}" unless status == 201

    result
  ensure
    GC.enable
    input&.close!
  end
end

if ARGV.fetch(0, "") == "--in-process"
  require "rack"
  require "rack/mock"
  require "tempfile"
  FW2.in_process(Integer(ARGV.fetch(1, "20")))
else
  FW2.over_http(Integer(ARGV.fetch(0, "20")))
end
