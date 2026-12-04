package idempotency

import (
	"context"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"sync/atomic"
	"time"
)

// EventType is the name of an [Event].
type EventType string

// The events of protocol FR-9.
const (
	EventClaimed        EventType = "claimed"
	EventSaved          EventType = "saved"
	EventReleased       EventType = "released"
	EventReplayed       EventType = "replayed"
	EventInProgress     EventType = "in-progress"
	EventKeyReused      EventType = "key-reused"
	EventMissingKey     EventType = "missing-key"
	EventInvalidKey     EventType = "invalid-key"
	EventTooLarge       EventType = "too-large"
	EventAnonymousScope EventType = "anonymous-scope"
)

// Event is what the middleware did with one request. OnEvent gets it.
type Event struct {
	// Type is what happened.
	Type EventType
	// Method is the request method.
	Method string
	// Path is the request path as received.
	Path string
	// StoreKey is the hashed store key. It is empty before the middleware makes it: for
	// missing-key, invalid-key and too-large.
	StoreKey string
	// Duration is the time from the start of the request in the middleware.
	Duration time.Duration
}

// Requirement tells if a request needs a key. With no key, a required request gets 400
// missing-key. See [RequireAll] and [RequirePaths].
type Requirement func(path, method string) bool

// RequireAll requires a key on each protected request.
func RequireAll() Requirement {
	return func(string, string) bool { return true }
}

// RequirePaths requires a key on the requests to these paths. A path is compared with the
// path as received, with no query string.
func RequirePaths(paths ...string) Requirement {
	list := slices.Clone(paths)
	return func(path, _ string) bool { return slices.Contains(list, path) }
}

// Options are the options of the middleware. Only Store has no default. The Gin and Echo
// adapters have the same options, with a Scope that reads their own context.
type Options struct {
	// Store keeps the records. It is required.
	Store Store
	// Scope returns the principal of a request, for example the id of the user. With no
	// value, the scope is a hash of the Authorization header, else "anonymous".
	Scope func(r *http.Request) string
	// Methods are the methods to protect. The default is POST and PATCH.
	Methods []string
	// Required tells which requests need a key. The default is none.
	Required Requirement
	// TTL is how long a completed record stays. The default is 24 hours.
	TTL time.Duration
	// LockTimeout is how long an in-flight record stays. The default is 60 seconds.
	LockTimeout time.Duration
	// SaveServerErrors saves a 5xx response too. The default is false.
	SaveServerErrors bool
	// MaxBodyBytes is the largest request body with protection. A bigger body passes with no
	// protection, and the middleware reports too-large. The default is 10 MiB.
	MaxBodyBytes int64
	// MaxResponseBytes is the largest response body that a record keeps. A bigger response
	// is replayed with an empty body. The default is 1 MiB.
	MaxResponseBytes int64
	// SaveHeaders are more response headers to keep.
	SaveHeaders []string
	// OnEvent gets each event. The default writes one debug line to Logger for each event,
	// and a warning for too-large and anonymous-scope.
	OnEvent func(Event)
	// Logger gets the default event lines and the errors of the store. The default is
	// [slog.Default].
	Logger *slog.Logger
}

// Action is what an adapter does with a request after [Engine.Begin].
type Action int

// The actions of a [Decision].
const (
	// Pass: run the handler with no protection.
	Pass Action = iota
	// Respond: write the response of the decision, and do not run the handler. It is a
	// replay or a problem.
	Respond
	// Proceed: run the handler, then call [Engine.Finish] with its response, or
	// [Engine.Abort] on a panic or an error.
	Proceed
)

// Decision is the result of [Engine.Begin].
type Decision struct {
	// Action is pass, respond or proceed.
	Action Action
	// Response is the response to write for Respond.
	Response SavedResponse
	// Ticket is the claim for Proceed.
	Ticket *Ticket
}

// Ticket is a claimed request. Give it to [Engine.Finish] or [Engine.Abort].
type Ticket struct {
	// StoreKey is the hashed key of the record.
	StoreKey string
	// Token is the token of the claim.
	Token string
	// Method is the request method.
	Method string
	// Path is the request path.
	Path string
	// Started is when the engine got the request.
	Started time.Time
}

// Request is one request, as an adapter gives it to the engine. [NewRequest] makes it from
// an [*http.Request].
type Request struct {
	// Method is the request method.
	Method string
	// Path is the path as received, with no query string.
	Path string
	// Target is the path and the query string as received.
	Target string
	// Key is the value of the Idempotency-Key header after the join of repeated lines, or
	// "" when the request has no such header.
	Key string
	// ContentType is the value of the Content-Type header.
	ContentType string
	// ContentLength is the value of the Content-Length header, or -1 when it is not known.
	ContentLength int64
	// Scope returns the scope of the request. The engine calls it only for a protected
	// request.
	Scope func() string
	// Body reads the body: limit bytes at most. The engine calls it only for a protected
	// request, and one time. The handler must still get the full body.
	Body func(limit int64) ([]byte, error)
}

// Engine is the protocol with no framework. An adapter calls Begin before the handler, then
// Finish or Abort. The net/http, Gin and Echo middlewares are such adapters. An Engine is safe
// for concurrent use.
type Engine struct {
	store            Store
	methods          map[string]bool
	required         Requirement
	ttl              time.Duration
	lockTimeout      time.Duration
	saveServerErrors bool
	maxBodyBytes     int64
	maxResponseBytes int64
	saveHeaders      []string
	onEvent          func(Event)
	logger           *slog.Logger
	anonymous        atomic.Bool
}

// NewEngine returns an engine with the options. It ignores Scope: the adapter gives the scope
// of each request. It panics when Store is nil.
func NewEngine(options Options) *Engine {
	if options.Store == nil {
		panic("idempotency: the Store option is required")
	}
	e := &Engine{
		store:            options.Store,
		methods:          map[string]bool{},
		required:         options.Required,
		ttl:              options.TTL,
		lockTimeout:      options.LockTimeout,
		saveServerErrors: options.SaveServerErrors,
		maxBodyBytes:     options.MaxBodyBytes,
		maxResponseBytes: options.MaxResponseBytes,
		saveHeaders:      slices.Clone(options.SaveHeaders),
		onEvent:          options.OnEvent,
		logger:           options.Logger,
	}
	methods := options.Methods
	if methods == nil {
		methods = DefaultMethods()
	}
	for _, method := range methods {
		e.methods[strings.ToUpper(method)] = true
	}
	if e.required == nil {
		e.required = func(string, string) bool { return false }
	}
	if e.ttl <= 0 {
		e.ttl = DefaultTTL
	}
	if e.lockTimeout <= 0 {
		e.lockTimeout = DefaultLockTimeout
	}
	if e.maxBodyBytes <= 0 {
		e.maxBodyBytes = DefaultMaxBodyBytes
	}
	if e.maxResponseBytes <= 0 {
		e.maxResponseBytes = DefaultMaxResponseBytes
	}
	if e.onEvent == nil {
		e.onEvent = e.logEvent
	}
	return e
}

// MaxResponseBytes returns the largest response body that a record keeps. An adapter keeps
// one byte more of a response, so that the engine sees that it is too large.
func (e *Engine) MaxResponseBytes() int64 { return e.maxResponseBytes }

// Logger returns the logger of the engine: the Logger option, else [slog.Default].
func (e *Engine) Logger() *slog.Logger {
	if e.logger != nil {
		return e.logger
	}
	return slog.Default()
}

var warnings = map[EventType]string{
	EventTooLarge:       "the body is over maxBodyBytes, so the request has no protection",
	EventAnonymousScope: "a required route has the anonymous scope, so all anonymous clients share its keys; set the Scope option",
}

func (e *Engine) logEvent(event Event) {
	attrs := []slog.Attr{
		slog.String("event", string(event.Type)),
		slog.String("method", event.Method),
		slog.String("path", event.Path),
	}
	if event.StoreKey != "" {
		attrs = append(attrs, slog.String("store_key", event.StoreKey))
	}
	attrs = append(attrs, slog.Duration("duration", event.Duration))
	if text, ok := warnings[event.Type]; ok {
		e.Logger().LogAttrs(context.Background(), slog.LevelWarn, "idempotency: "+text, attrs...)
		return
	}
	e.Logger().LogAttrs(context.Background(), slog.LevelDebug, "idempotency: "+string(event.Type), attrs...)
}

// LogError writes an error of the store to the logger of the engine.
func (e *Engine) LogError(message string, err error, ticket *Ticket) {
	attrs := []slog.Attr{slog.String("error", err.Error())}
	if ticket != nil {
		attrs = append(attrs,
			slog.String("method", ticket.Method),
			slog.String("path", ticket.Path),
			slog.String("store_key", ticket.StoreKey))
	}
	e.Logger().LogAttrs(context.Background(), slog.LevelError, "idempotency: "+message, attrs...)
}

// Begin decides what happens to a request before the handler (protocol steps 1 to 6). It
// returns an error only when the body or the store fails.
func (e *Engine) Begin(ctx context.Context, request Request) (Decision, error) {
	started := time.Now()
	method := strings.ToUpper(request.Method)
	path := request.Path
	emit := func(t EventType, storeKey string) {
		e.onEvent(Event{Type: t, Method: method, Path: path, StoreKey: storeKey, Duration: time.Since(started)})
	}
	problem := func(name ProblemName, storeKey string) (Decision, error) {
		emit(EventType(name), storeKey)
		return Decision{Action: Respond, Response: ProblemResponse(name)}, nil
	}

	if !e.methods[method] {
		return Decision{Action: Pass}, nil
	}
	parsed := ParseKey(request.Key)
	switch parsed.Result {
	case KeyMissing:
		if e.required(path, method) {
			return problem(ProblemMissingKey, "")
		}
		return Decision{Action: Pass}, nil
	case KeyInvalid:
		return problem(ProblemInvalidKey, "")
	}

	if request.ContentLength > e.maxBodyBytes {
		emit(EventTooLarge, "")
		return Decision{Action: Pass}, nil
	}
	body, err := request.Body(e.maxBodyBytes + 1)
	if err != nil {
		return Decision{}, err
	}
	if int64(len(body)) > e.maxBodyBytes {
		emit(EventTooLarge, "")
		return Decision{Action: Pass}, nil
	}

	scope := request.Scope()
	storeKey := StoreKey(scope, method, path, parsed.Key)
	if scope == AnonymousScope && e.required(path, method) && e.anonymous.CompareAndSwap(false, true) {
		emit(EventAnonymousScope, storeKey)
	}
	fingerprint := Fingerprint(method, request.Target, request.ContentType, body)
	claim, err := e.store.Claim(ctx, storeKey, fingerprint, e.lockTimeout)
	if err != nil {
		return Decision{}, err
	}
	switch {
	case claim.Outcome == Claimed:
		emit(EventClaimed, storeKey)
		return Decision{Action: Proceed, Ticket: &Ticket{
			StoreKey: storeKey, Token: claim.Token, Method: method, Path: path, Started: started,
		}}, nil
	case claim.Fingerprint != fingerprint:
		return problem(ProblemKeyReused, storeKey)
	case claim.Outcome == InFlight:
		return problem(ProblemInProgress, storeKey)
	}
	emit(EventReplayed, storeKey)
	return Decision{Action: Respond, Response: e.Replay(*claim.Response)}, nil
}

// Finish saves or releases the record after the handler, by the status of its response
// (protocol FR-5 and FR-6). Give the status, each header and the body. A body of more than
// MaxResponseBytes is saved as an empty body.
func (e *Engine) Finish(ctx context.Context, ticket *Ticket, response SavedResponse) error {
	if SaveDecision(response.Status, e.saveServerErrors) == Release {
		return e.Abort(ctx, ticket)
	}
	body := response.Body
	if !FitsResponseLimit(int64(len(body)), e.maxResponseBytes) {
		body = []byte{}
	}
	saved := SavedResponse{
		Status:  response.Status,
		Headers: SavedHeaders(response.Headers, e.saveHeaders),
		Body:    body,
	}
	if err := e.store.Complete(ctx, ticket.StoreKey, ticket.Token, saved, e.ttl); err != nil {
		return err
	}
	e.emitTicket(EventSaved, ticket)
	return nil
}

// Abort releases the record after a panic or an error of the handler, so that a retry runs
// the handler again.
func (e *Engine) Abort(ctx context.Context, ticket *Ticket) error {
	if err := e.store.Release(ctx, ticket.StoreKey, ticket.Token); err != nil {
		return err
	}
	e.emitTicket(EventReleased, ticket)
	return nil
}

// Replay returns a saved response with the replay header.
func (e *Engine) Replay(saved SavedResponse) SavedResponse {
	headers := append(slices.Clone(saved.Headers), Header{Name: strings.ToLower(ReplayedHeader), Value: ReplayedValue})
	return SavedResponse{Status: saved.Status, Headers: headers, Body: saved.Body}
}

func (e *Engine) emitTicket(t EventType, ticket *Ticket) {
	e.onEvent(Event{
		Type:     t,
		Method:   ticket.Method,
		Path:     ticket.Path,
		StoreKey: ticket.StoreKey,
		Duration: time.Since(ticket.Started),
	})
}
