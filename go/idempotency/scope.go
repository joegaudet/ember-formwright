package idempotency

import (
	"crypto/sha256"
	"encoding/hex"
	"strings"
)

// AnonymousScope is the scope of a request with no user and no Authorization header.
const AnonymousScope = "anonymous"

// SHA256Hex returns the hex SHA-256 of the bytes: 64 lower-case hex characters.
func SHA256Hex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// DefaultScope returns the scope of a request (protocol FR-2): "user:<id>" for a known user,
// else "authorization:<SHA-256 of the Authorization header>", else "anonymous". An empty
// value counts as no value.
func DefaultScope(user, authorization string) string {
	if user != "" {
		return "user:" + user
	}
	if authorization != "" {
		return "authorization:" + SHA256Hex([]byte(authorization))
	}
	return AnonymousScope
}

// StoreKey returns the key of a record in the store (protocol FR-2): the hex SHA-256 of the
// scope, the method in upper case, the path with no query string and the key, with a line
// feed between each part. A store dump shows no client key and no user id.
func StoreKey(scope, method, path, key string) string {
	return SHA256Hex([]byte(strings.Join([]string{scope, strings.ToUpper(method), path, key}, "\n")))
}
