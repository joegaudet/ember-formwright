# frozen_string_literal: true

require "openssl"
require "stringio"

module Formwright
  module Idempotency
    CRLF = "\r\n".b.freeze
    DASH = 0x2d
    WHITESPACE = /\A[\t\n\v\f\r ]+|[\t\n\v\f\r ]+\z/
    # The fingerprint hashes a big part in reads of this size, so it does not copy the part.
    READ_SIZE = 64 * 1024
    private_constant :CRLF, :DASH, :WHITESPACE, :READ_SIZE

    module_function

    # The boundary of a multipart/form-data content type. The compare of the media type and of
    # the parameter name ignores case, and a boundary in quotes loses its quotes.
    #
    # @param content_type [String, nil] the value of the Content-Type header
    # @return [String, nil] the boundary, or nil for another media type or no boundary parameter
    def boundary_of(content_type)
      return nil if content_type.nil? || content_type.empty?

      type, *parameters = content_type.split(";", -1)
      return nil unless type.to_s.gsub(WHITESPACE, "").downcase == "multipart/form-data"

      parameters.each do |parameter|
        equals = parameter.index("=")
        next if equals.nil? || parameter[0, equals].gsub(WHITESPACE, "").downcase != "boundary"

        value = parameter[(equals + 1)..].gsub(WHITESPACE, "")
        value = value[1...-1] if value.length >= 2 && value.start_with?('"') && value.end_with?('"')
        return value.empty? ? nil : value
      end
      nil
    end

    # Splits a multipart/form-data body into its parts, without the boundary lines. A browser
    # makes a new boundary for each send, so the fingerprint uses the parts only (FR-3a of the
    # protocol page).
    #
    # @param body [String] the raw body
    # @param boundary [String] the boundary from {boundary_of}
    # @return [Array<String>, nil] the bytes of each part (headers and content), or nil when the
    #   body has no delimiter or no closing delimiter
    def multipart_parts(body, boundary)
      body = body.b unless body.encoding == Encoding::BINARY
      multipart_ranges(body, boundary)&.map { |start, length| body.byteslice(start, length) }
    end

    # The byte ranges of the parts of a multipart/form-data body, as {multipart_parts} finds them.
    #
    # @param body [String] the raw body, in the binary encoding
    # @param boundary [String] the boundary from {boundary_of}
    # @return [Array<Array(Integer, Integer)>, nil] the start and the length of each part, or nil
    def multipart_ranges(body, boundary)
      delimiter = "--#{boundary}".b
      following = CRLF + delimiter
      if body.start_with?(delimiter)
        position = 0
      else
        found = body.index(following)
        return nil if found.nil?

        position = found + 2
      end
      ranges = []
      loop do
        position += delimiter.bytesize
        return ranges if body.getbyte(position) == DASH && body.getbyte(position + 1) == DASH

        line_end = body.index(CRLF, position)
        return nil if line_end.nil?

        start = line_end + 2
        finish = body.index(following, start)
        return nil if finish.nil?

        ranges << [start, finish - start]
        position = finish + 2
      end
    end

    # The fingerprint of a request: the hex SHA-256 of the method, the target and the body,
    # with a line feed after the method and after the target. For multipart/form-data, the body
    # is "multipart/form-data" LF, then the hex SHA-256 of each part and LF.
    #
    # @param request_method [String] the request method; it is put in upper case
    # @param target [String] the request target as received: the path and the query string
    # @param content_type [String, nil] the value of the Content-Type header
    # @param body [String] the raw body bytes
    # @return [String] 64 lower-case hex characters
    def fingerprint(request_method:, target:, body:, content_type: nil)
      boundary = boundary_of(content_type)
      if boundary
        bytes = body.encoding == Encoding::BINARY ? body : body.b
        ranges = multipart_ranges(bytes, boundary)
      end
      if ranges
        body = +"multipart/form-data\n"
        ranges.each { |start, length| body << part_digest(bytes, start, length) << "\n" }
      end
      digest = OpenSSL::Digest.new("SHA256")
      # The digest reads the bytes of each string, whatever its encoding, so the body is not copied.
      digest << request_method.to_s.upcase << "\n" << target.to_s << "\n" << body
      digest.hexdigest
    end

    # The hex SHA-256 of a range of the body. A big range goes through one buffer, because
    # String#byteslice copies a range in the middle of a string.
    def part_digest(body, start, length)
      return sha256_hex(body.byteslice(start, length)) if length <= READ_SIZE

      digest = OpenSSL::Digest.new("SHA256")
      input = StringIO.new(body)
      input.pos = start
      buffer = String.new(capacity: READ_SIZE, encoding: Encoding::BINARY)
      remaining = length
      while remaining.positive? && input.read([READ_SIZE, remaining].min, buffer)
        digest << buffer
        remaining -= buffer.bytesize
      end
      digest.hexdigest
    end
    private_class_method :part_digest
  end
end
