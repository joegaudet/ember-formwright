package idempotency

// Each pure part of the engine against the shared vectors in protocol/vectors. The engines of
// the other languages load the same files, with no copy (NFR-1 of the protocol page).

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"
)

const vectorFolder = "../../protocol/vectors"

func loadVectors(t *testing.T, name string, into any) {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(vectorFolder, name+".json"))
	if err != nil {
		t.Fatalf("read %s.json: %v", name, err)
	}
	if err := json.Unmarshal(data, into); err != nil {
		t.Fatalf("parse %s.json: %v", name, err)
	}
}

func TestProtocolVersion(t *testing.T) {
	data, err := os.ReadFile("../../protocol/VERSION")
	if err != nil {
		t.Fatal(err)
	}
	if got := strings.TrimSpace(string(data)); got != strconv.Itoa(ProtocolVersion) {
		t.Fatalf("protocol/VERSION is %s, the engine implements %d", got, ProtocolVersion)
	}
}

func TestKeyVectors(t *testing.T) {
	var file struct {
		Cases []struct {
			Name     string  `json:"name"`
			Header   *string `json:"header"`
			Expected struct {
				Result string `json:"result"`
				Key    string `json:"key"`
			} `json:"expected"`
		} `json:"cases"`
	}
	loadVectors(t, "keys", &file)
	if len(file.Cases) == 0 {
		t.Fatal("keys.json has no cases")
	}
	for _, c := range file.Cases {
		t.Run(c.Name, func(t *testing.T) {
			header := ""
			if c.Header != nil {
				header = *c.Header
			}
			got := ParseKey(header)
			if string(got.Result) != c.Expected.Result || got.Key != c.Expected.Key {
				t.Fatalf("ParseKey(%q) = %+v, want %+v", header, got, c.Expected)
			}
		})
	}
}

func TestStoreKeyVectors(t *testing.T) {
	var file struct {
		Scopes []struct {
			Name          string  `json:"name"`
			User          *string `json:"user"`
			Authorization *string `json:"authorization"`
			Expected      string  `json:"expected"`
		} `json:"scopes"`
		StoreKeys []struct {
			Name     string `json:"name"`
			Scope    string `json:"scope"`
			Method   string `json:"method"`
			Path     string `json:"path"`
			Key      string `json:"key"`
			Input    string `json:"input"`
			Expected string `json:"expected"`
		} `json:"storeKeys"`
	}
	loadVectors(t, "store-key", &file)
	if len(file.Scopes) == 0 || len(file.StoreKeys) == 0 {
		t.Fatal("store-key.json has no cases")
	}
	value := func(s *string) string {
		if s == nil {
			return ""
		}
		return *s
	}
	for _, c := range file.Scopes {
		t.Run("scope: "+c.Name, func(t *testing.T) {
			if got := DefaultScope(value(c.User), value(c.Authorization)); got != c.Expected {
				t.Fatalf("DefaultScope = %q, want %q", got, c.Expected)
			}
		})
	}
	for _, c := range file.StoreKeys {
		t.Run("store key: "+c.Name, func(t *testing.T) {
			if got := StoreKey(c.Scope, c.Method, c.Path, c.Key); got != c.Expected {
				t.Fatalf("StoreKey = %q, want %q", got, c.Expected)
			}
			if got := SHA256Hex([]byte(c.Input)); got != c.Expected {
				t.Fatalf("SHA256Hex(input) = %q, want %q", got, c.Expected)
			}
		})
	}
}

func TestFingerprintVectors(t *testing.T) {
	var file struct {
		Cases []struct {
			Name        string  `json:"name"`
			Method      string  `json:"method"`
			Target      string  `json:"target"`
			ContentType *string `json:"contentType"`
			Body        *string `json:"body"`
			BodyBase64  *string `json:"bodyBase64"`
			Expected    struct {
				Canonical   string   `json:"canonical"`
				Fingerprint string   `json:"fingerprint"`
				PartDigests []string `json:"partDigests"`
			} `json:"expected"`
		} `json:"cases"`
	}
	loadVectors(t, "fingerprint", &file)
	if len(file.Cases) == 0 {
		t.Fatal("fingerprint.json has no cases")
	}
	for _, c := range file.Cases {
		t.Run(c.Name, func(t *testing.T) {
			var body []byte
			switch {
			case c.BodyBase64 != nil:
				decoded, err := base64.StdEncoding.DecodeString(*c.BodyBase64)
				if err != nil {
					t.Fatal(err)
				}
				body = decoded
			case c.Body != nil:
				body = []byte(*c.Body)
			}
			contentType := ""
			if c.ContentType != nil {
				contentType = *c.ContentType
			}
			if got := Fingerprint(c.Method, c.Target, contentType, body); got != c.Expected.Fingerprint {
				t.Fatalf("Fingerprint = %q, want %q", got, c.Expected.Fingerprint)
			}
			var parts [][]byte
			ok := false
			if boundary, found := BoundaryOf(contentType); found {
				parts, ok = MultipartParts(body, boundary)
			}
			canonical := "raw"
			if ok {
				canonical = "multipart"
			}
			if canonical != c.Expected.Canonical {
				t.Fatalf("canonical body %q, want %q", canonical, c.Expected.Canonical)
			}
			if ok {
				digests := make([]string, 0, len(parts))
				for _, part := range parts {
					digests = append(digests, SHA256Hex(part))
				}
				if !reflect.DeepEqual(digests, nonNil(c.Expected.PartDigests)) {
					t.Fatalf("part digests %v, want %v", digests, c.Expected.PartDigests)
				}
			}
		})
	}
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func TestResponseVectors(t *testing.T) {
	var file struct {
		ReplayHeader []string `json:"replayHeader"`
		Defaults     struct {
			Methods            []string `json:"methods"`
			TTLSeconds         int64    `json:"ttlSeconds"`
			LockTimeoutSeconds int64    `json:"lockTimeoutSeconds"`
			MaxBodyBytes       int64    `json:"maxBodyBytes"`
			MaxResponseBytes   int64    `json:"maxResponseBytes"`
		} `json:"defaults"`
		SavedHeaders []string `json:"savedHeaders"`
		NeverSaved   []string `json:"neverSaved"`
		Statuses     []struct {
			Status           int    `json:"status"`
			SaveServerErrors bool   `json:"saveServerErrors"`
			Expected         string `json:"expected"`
		} `json:"statuses"`
		Headers []struct {
			Name        string     `json:"name"`
			Headers     [][]string `json:"headers"`
			SaveHeaders []string   `json:"saveHeaders"`
			Expected    [][]string `json:"expected"`
		} `json:"headers"`
		Bodies []struct {
			Name             string `json:"name"`
			BodyBytes        int64  `json:"bodyBytes"`
			MaxResponseBytes int64  `json:"maxResponseBytes"`
			Expected         string `json:"expected"`
		} `json:"bodies"`
	}
	loadVectors(t, "response", &file)

	t.Run("the replay header", func(t *testing.T) {
		if got := []string{ReplayedHeader, ReplayedValue}; !reflect.DeepEqual(got, file.ReplayHeader) {
			t.Fatalf("replay header %v, want %v", got, file.ReplayHeader)
		}
	})

	t.Run("the defaults", func(t *testing.T) {
		if got := DefaultMethods(); !reflect.DeepEqual(got, file.Defaults.Methods) {
			t.Fatalf("methods %v, want %v", got, file.Defaults.Methods)
		}
		if DefaultTTL != time.Duration(file.Defaults.TTLSeconds)*time.Second {
			t.Fatalf("ttl %v, want %ds", DefaultTTL, file.Defaults.TTLSeconds)
		}
		if DefaultLockTimeout != time.Duration(file.Defaults.LockTimeoutSeconds)*time.Second {
			t.Fatalf("lock timeout %v, want %ds", DefaultLockTimeout, file.Defaults.LockTimeoutSeconds)
		}
		if DefaultMaxBodyBytes != file.Defaults.MaxBodyBytes {
			t.Fatalf("max body %d, want %d", DefaultMaxBodyBytes, file.Defaults.MaxBodyBytes)
		}
		if DefaultMaxResponseBytes != file.Defaults.MaxResponseBytes {
			t.Fatalf("max response %d, want %d", DefaultMaxResponseBytes, file.Defaults.MaxResponseBytes)
		}
		if got := SavedHeaderNames(); !reflect.DeepEqual(got, file.SavedHeaders) {
			t.Fatalf("saved headers %v, want %v", got, file.SavedHeaders)
		}
		if got := NeverSavedHeaderNames(); !reflect.DeepEqual(got, file.NeverSaved) {
			t.Fatalf("never saved %v, want %v", got, file.NeverSaved)
		}
	})

	for _, c := range file.Statuses {
		name := "status " + strconv.Itoa(c.Status) + ", saveServerErrors " + strconv.FormatBool(c.SaveServerErrors)
		t.Run(name, func(t *testing.T) {
			if got := SaveDecision(c.Status, c.SaveServerErrors); string(got) != c.Expected {
				t.Fatalf("SaveDecision = %q, want %q", got, c.Expected)
			}
		})
	}

	for _, c := range file.Headers {
		t.Run("headers: "+c.Name, func(t *testing.T) {
			in := make([]Header, 0, len(c.Headers))
			for _, pair := range c.Headers {
				in = append(in, Header{Name: pair[0], Value: pair[1]})
			}
			want := make([]Header, 0, len(c.Expected))
			for _, pair := range c.Expected {
				want = append(want, Header{Name: pair[0], Value: pair[1]})
			}
			if got := SavedHeaders(in, c.SaveHeaders); !reflect.DeepEqual(got, want) {
				t.Fatalf("SavedHeaders = %v, want %v", got, want)
			}
		})
	}

	for _, c := range file.Bodies {
		t.Run("body: "+c.Name, func(t *testing.T) {
			got := "empty"
			if FitsResponseLimit(c.BodyBytes, c.MaxResponseBytes) {
				got = "kept"
			}
			if got != c.Expected {
				t.Fatalf("body %q, want %q", got, c.Expected)
			}
		})
	}
}

func TestProblemVectors(t *testing.T) {
	var file struct {
		Headers  map[string]string `json:"headers"`
		Problems []struct {
			Name    string            `json:"name"`
			Status  int               `json:"status"`
			Headers map[string]string `json:"headers"`
			Body    map[string]any    `json:"body"`
		} `json:"problems"`
	}
	loadVectors(t, "problems", &file)
	if len(file.Problems) != 4 {
		t.Fatalf("problems.json has %d problems, want 4", len(file.Problems))
	}
	for _, p := range file.Problems {
		t.Run(p.Name, func(t *testing.T) {
			response := ProblemResponse(ProblemName(p.Name))
			if response.Status != p.Status {
				t.Fatalf("status %d, want %d", response.Status, p.Status)
			}
			want := map[string]string{}
			for name, value := range file.Headers {
				want[strings.ToLower(name)] = value
			}
			for name, value := range p.Headers {
				want[strings.ToLower(name)] = value
			}
			got := map[string]string{}
			for _, h := range response.Headers {
				got[h.Name] = h.Value
			}
			if !reflect.DeepEqual(got, want) {
				t.Fatalf("headers %v, want %v", got, want)
			}
			var body map[string]any
			if err := json.Unmarshal(response.Body, &body); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(body, p.Body) {
				t.Fatalf("body %v, want %v", body, p.Body)
			}
		})
	}
}
