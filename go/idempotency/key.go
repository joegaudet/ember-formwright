package idempotency

import (
	"regexp"
	"strings"
)

// KeyHeader is the name of the request header.
const KeyHeader = "Idempotency-Key"

// KeyPattern is the published format of a key: 16 to 255 characters from A-Z, a-z, 0-9, ".",
// "_", ":" and "-". A UUID matches it.
var KeyPattern = regexp.MustCompile(`^[A-Za-z0-9._:-]{16,255}$`)

var quoted = regexp.MustCompile(`^"([^"\\]*)"$`)

// KeyResultKind is the result of [ParseKey]: valid, missing or invalid.
type KeyResultKind string

// The results of [ParseKey].
const (
	KeyValid   KeyResultKind = "valid"
	KeyMissing KeyResultKind = "missing"
	KeyInvalid KeyResultKind = "invalid"
)

// KeyResult is what [ParseKey] reads from the header.
type KeyResult struct {
	// Result is valid, missing or invalid.
	Result KeyResultKind
	// Key is the key of a valid result, else empty.
	Key string
}

// ParseKey reads the value of the Idempotency-Key header (protocol FR-1). The value is a
// Structured Field string ("8e03978e-…") or, as Stripe clients send it, a bare token.
//
// Give the field value after the framework joins repeated lines with ", ". An empty value is
// a missing key, so give "" when the request has no such header.
func ParseKey(header string) KeyResult {
	value := strings.Trim(header, " \t")
	if value == "" {
		return KeyResult{Result: KeyMissing}
	}
	candidate := value
	if match := quoted.FindStringSubmatch(value); match != nil {
		candidate = match[1]
	}
	if !KeyPattern.MatchString(candidate) {
		return KeyResult{Result: KeyInvalid}
	}
	return KeyResult{Result: KeyValid, Key: candidate}
}
