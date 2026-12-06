package idempotency

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"strings"
)

// BoundaryOf returns the boundary of a multipart/form-data content type. It returns false
// for another media type or for no boundary parameter (protocol FR-3a).
func BoundaryOf(contentType string) (string, bool) {
	parts := strings.Split(contentType, ";")
	if strings.ToLower(strings.TrimSpace(parts[0])) != "multipart/form-data" {
		return "", false
	}
	for _, parameter := range parts[1:] {
		name, value, found := strings.Cut(parameter, "=")
		if !found || strings.ToLower(strings.TrimSpace(name)) != "boundary" {
			continue
		}
		value = strings.TrimSpace(value)
		if len(value) >= 2 && strings.HasPrefix(value, `"`) && strings.HasSuffix(value, `"`) {
			value = value[1 : len(value)-1]
		}
		return value, value != ""
	}
	return "", false
}

var crlf = []byte("\r\n")

// MultipartParts splits a multipart/form-data body into its parts, without the boundary lines
// (protocol FR-3a). Each part has its headers and its content. It returns false when the body
// has no delimiter or no closing delimiter.
func MultipartParts(body []byte, boundary string) ([][]byte, bool) {
	delimiter := []byte("--" + boundary)
	next := append(append([]byte{}, crlf...), delimiter...)
	position := 0
	if !bytes.HasPrefix(body, delimiter) {
		found := bytes.Index(body, next)
		if found < 0 {
			return nil, false
		}
		position = found + 2
	}
	parts := [][]byte{}
	for {
		position += len(delimiter)
		if position+1 < len(body) && body[position] == '-' && body[position+1] == '-' {
			return parts, true
		}
		lineEnd := indexFrom(body, crlf, position)
		if lineEnd < 0 {
			return nil, false
		}
		start := lineEnd + 2
		end := indexFrom(body, next, start)
		if end < 0 {
			return nil, false
		}
		parts = append(parts, body[start:end])
		position = end + 2
	}
}

func indexFrom(haystack, needle []byte, from int) int {
	if from > len(haystack) {
		return -1
	}
	found := bytes.Index(haystack[from:], needle)
	if found < 0 {
		return -1
	}
	return from + found
}

// Fingerprint returns the fingerprint of a request (protocol FR-3): the hex SHA-256 of the
// method in upper case, the target (the path and the query string as received) and the body,
// with a line feed after the method and after the target. For multipart/form-data, the body
// is "multipart/form-data" LF, then the hex SHA-256 of each part and LF, because a browser
// makes a new boundary for each send. When the split fails, the body is the raw bytes.
func Fingerprint(method, target, contentType string, body []byte) string {
	hash := sha256.New()
	hash.Write([]byte(strings.ToUpper(method) + "\n" + target + "\n"))
	var parts [][]byte
	ok := false
	if boundary, found := BoundaryOf(contentType); found {
		parts, ok = MultipartParts(body, boundary)
	}
	if ok {
		hash.Write([]byte("multipart/form-data\n"))
		for _, part := range parts {
			hash.Write([]byte(SHA256Hex(part) + "\n"))
		}
	} else {
		hash.Write(body)
	}
	return hex.EncodeToString(hash.Sum(nil))
}
