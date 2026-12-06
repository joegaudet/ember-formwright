package idempotency

import (
	"bytes"
	"strings"
	"testing"
)

func TestReadLimited(t *testing.T) {
	data := strings.Repeat("a", 100)
	cases := []struct {
		name          string
		limit, length int64
		want          int
	}{
		{"known length under the limit", 200, 100, 100},
		{"unknown length", 200, -1, 100},
		{"length at the limit", 100, 100, 100},
		{"body over the limit", 50, 100, 50},
		{"a length that is too small", 200, 10, 100},
		{"a length that is too large", 200, 150, 100},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := readLimited(strings.NewReader(data), c.limit, c.length)
			if err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(got, []byte(data[:c.want])) {
				t.Fatalf("got %d bytes, want %d", len(got), c.want)
			}
		})
	}
}
