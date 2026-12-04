package idempotency

import "encoding/json"

// ProblemTypeBase is the base of each problem type: the guide page.
const ProblemTypeBase = "https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md"

// ProblemName is the name of a problem of the protocol.
type ProblemName string

// The four problems (protocol FR-7).
const (
	ProblemMissingKey ProblemName = "missing-key"
	ProblemInvalidKey ProblemName = "invalid-key"
	ProblemInProgress ProblemName = "in-progress"
	ProblemKeyReused  ProblemName = "key-reused"
)

// ProblemDetails is an RFC 9457 problem body.
type ProblemDetails struct {
	// Type is a link to the guide section of the problem.
	Type string `json:"type"`
	// Title is the title of the draft example.
	Title string `json:"title"`
	// Status is the HTTP status.
	Status int `json:"status"`
	// Detail is the detail of the draft example.
	Detail string `json:"detail"`
}

func problem(name ProblemName, status int, title, detail string) ProblemDetails {
	return ProblemDetails{Type: ProblemTypeBase + "#" + string(name), Title: title, Status: status, Detail: detail}
}

// Problems returns the four problems. The title and the detail of missing-key, in-progress and
// key-reused are the text of draft-ietf-httpapi-idempotency-key-header-09, section 2.7.
func Problems() map[ProblemName]ProblemDetails {
	return map[ProblemName]ProblemDetails{
		ProblemMissingKey: problem(ProblemMissingKey, 400,
			"Idempotency-Key is missing",
			"This operation is idempotent and it requires correct usage of Idempotency Key."),
		ProblemInvalidKey: problem(ProblemInvalidKey, 400,
			"Idempotency-Key is not valid",
			`An Idempotency-Key is a string of 16 to 255 characters from A-Z, a-z, 0-9, ".", "_", ":" and "-".`),
		ProblemInProgress: problem(ProblemInProgress, 409,
			"A request is outstanding for this Idempotency-Key",
			"A request with the same Idempotency-Key for the same operation is being processed or is outstanding."),
		ProblemKeyReused: problem(ProblemKeyReused, 422,
			"Idempotency-Key is already used",
			"This operation is idempotent and it requires correct usage of Idempotency Key. Idempotency Key must not be reused across different payloads of this operation."),
	}
}

var problemBodies = func() map[ProblemName][]byte {
	bodies := map[ProblemName][]byte{}
	for name, details := range Problems() {
		body, err := json.Marshal(details)
		if err != nil {
			panic(err)
		}
		bodies[name] = body
	}
	return bodies
}()

// ProblemResponse returns the response of a problem: its status,
// Content-Type: application/problem+json, Content-Language: en, Retry-After: 1 for
// in-progress, and the JSON body.
func ProblemResponse(name ProblemName) SavedResponse {
	headers := []Header{
		{Name: "content-type", Value: "application/problem+json"},
		{Name: "content-language", Value: "en"},
	}
	if name == ProblemInProgress {
		headers = append(headers, Header{Name: "retry-after", Value: "1"})
	}
	return SavedResponse{
		Status:  Problems()[name].Status,
		Headers: headers,
		Body:    append([]byte(nil), problemBodies[name]...),
	}
}
