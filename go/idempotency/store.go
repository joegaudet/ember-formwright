package idempotency

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"time"
)

// Outcome is the result kind of [Store.Claim].
type Outcome string

// The outcomes of a claim.
const (
	// Claimed: the caller owns the record and runs the handler.
	Claimed Outcome = "claimed"
	// InFlight: another request runs the handler now.
	InFlight Outcome = "in-flight"
	// Completed: a request finished, and the store has its response.
	Completed Outcome = "completed"
)

// Claim is the result of [Store.Claim].
type Claim struct {
	// Outcome is claimed, in-flight or completed.
	Outcome Outcome
	// Token is the token of a claimed record. Only its holder can complete or release it.
	Token string
	// Fingerprint is the fingerprint of an in-flight or a completed record.
	Fingerprint string
	// Response is the saved response of a completed record.
	Response *SavedResponse
}

// Store keeps the records (protocol FR-8). Claim is atomic. Complete and Release change a
// record only when it is in flight and has the token of the caller, so a request whose lock
// expired cannot change a newer one. A record is live until its expiry time, and that time
// included.
type Store interface {
	// Claim claims the record of a store key. With no live record, it writes an in-flight
	// record that expires after lockTimeout, and returns Claimed with a new random token.
	// Else it returns the state and the fingerprint of the record, and the response of a
	// completed record.
	Claim(ctx context.Context, storeKey, fingerprint string, lockTimeout time.Duration) (Claim, error)
	// Complete saves the response of a claimed record. The record then expires after ttl.
	Complete(ctx context.Context, storeKey, token string, response SavedResponse, ttl time.Duration) error
	// Release deletes a claimed record, so that the next request runs the handler.
	Release(ctx context.Context, storeKey, token string) error
}

// NewToken returns a new random token: 32 hex characters. A store calls it for each claim.
func NewToken() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}

// CopyResponse returns a deep copy of a response, so that a store keeps no slice of the
// caller.
func CopyResponse(response SavedResponse) SavedResponse {
	headers := make([]Header, len(response.Headers))
	copy(headers, response.Headers)
	body := make([]byte, len(response.Body))
	copy(body, response.Body)
	return SavedResponse{Status: response.Status, Headers: headers, Body: body}
}
