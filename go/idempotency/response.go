package idempotency

import (
	"encoding/json"
	"errors"
	"strings"
	"time"
)

// ProtocolVersion is the version of the Idempotency Protocol that this engine implements. It
// is the number in protocol/VERSION.
const ProtocolVersion = 1

// The defaults of the options.
const (
	// DefaultTTL is how long a completed record stays: 24 hours.
	DefaultTTL = 24 * time.Hour
	// DefaultLockTimeout is how long an in-flight record stays: 60 seconds.
	DefaultLockTimeout = 60 * time.Second
	// DefaultMaxBodyBytes is the largest request body with protection: 10 MiB.
	DefaultMaxBodyBytes int64 = 10 << 20
	// DefaultMaxResponseBytes is the largest response body that a record keeps: 1 MiB.
	DefaultMaxResponseBytes int64 = 1 << 20
)

// The header that marks a replay.
const (
	ReplayedHeader = "Idempotent-Replayed"
	ReplayedValue  = "true"
)

// DefaultMethods returns the methods that the middleware protects by default: POST and PATCH.
func DefaultMethods() []string { return []string{"POST", "PATCH"} }

// SavedHeaderNames returns the response headers that a record keeps (protocol FR-6). The
// SaveHeaders option adds more.
func SavedHeaderNames() []string {
	return []string{
		"content-type",
		"content-language",
		"location",
		"etag",
		"last-modified",
		"cache-control",
		"link",
	}
}

// NeverSavedHeaderNames returns the response headers that a record never keeps, also when
// SaveHeaders names them.
func NeverSavedHeaderNames() []string {
	return []string{"set-cookie", "content-length", "transfer-encoding"}
}

// Header is one response header: a name and a value. In JSON it is the array [name, value].
type Header struct {
	Name  string
	Value string
}

// MarshalJSON writes the header as [name, value].
func (h Header) MarshalJSON() ([]byte, error) {
	return json.Marshal([2]string{h.Name, h.Value})
}

// UnmarshalJSON reads a header from [name, value].
func (h *Header) UnmarshalJSON(data []byte) error {
	var pair []string
	if err := json.Unmarshal(data, &pair); err != nil {
		return err
	}
	if len(pair) != 2 {
		return errors.New("idempotency: a header is an array of a name and a value")
	}
	h.Name, h.Value = pair[0], pair[1]
	return nil
}

// SavedResponse is a response as the store keeps it and as the middleware replays it.
type SavedResponse struct {
	// Status is the HTTP status.
	Status int `json:"status"`
	// Headers are the kept headers: lower-case names, in the order of the response.
	Headers []Header `json:"headers"`
	// Body is empty when the response was over MaxResponseBytes.
	Body []byte `json:"body"`
}

// SaveResult is what the middleware does with a record after the handler.
type SaveResult string

// The results of [SaveDecision].
const (
	Save    SaveResult = "save"
	Release SaveResult = "release"
)

// SaveDecision returns what the middleware does with a record after the handler (protocol
// FR-5). A 408, a 425 and a 429 release the record. A status of 500 or more releases it,
// unless saveServerErrors is true. Each other status saves it.
func SaveDecision(status int, saveServerErrors bool) SaveResult {
	if status == 408 || status == 425 || status == 429 {
		return Release
	}
	if status >= 500 && !saveServerErrors {
		return Release
	}
	return Save
}

// SavedHeaders returns the headers that a record keeps (protocol FR-6): the names of
// [SavedHeaderNames] and of saveHeaders (in any case), never the names of
// [NeverSavedHeaderNames]. The names are in lower case, in the order of the response, and a
// repeated header keeps each value.
func SavedHeaders(headers []Header, saveHeaders []string) []Header {
	keep := map[string]bool{}
	for _, name := range SavedHeaderNames() {
		keep[name] = true
	}
	for _, name := range saveHeaders {
		keep[strings.ToLower(name)] = true
	}
	for _, name := range NeverSavedHeaderNames() {
		delete(keep, name)
	}
	out := []Header{}
	for _, h := range headers {
		lower := strings.ToLower(h.Name)
		if keep[lower] {
			out = append(out, Header{Name: lower, Value: h.Value})
		}
	}
	return out
}

// FitsResponseLimit reports whether a record keeps a body of this size: true when the body is
// at the limit or under it.
func FitsResponseLimit(bytes, maxResponseBytes int64) bool {
	return bytes <= maxResponseBytes
}
