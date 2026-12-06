package httpapi

import (
	"encoding/json"
	"github.com/example/studyflow/internal/event"
	"github.com/example/studyflow/internal/security"
	"github.com/example/studyflow/internal/service"
	"github.com/example/studyflow/internal/store"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestExploreHTTP(t *testing.T) {
	repo := store.NewMemory()
	bus := event.NewBus()
	tokens := security.NewTokenManager("integration-test-secret-long-enough", "test", time.Hour)
	handler := NewHandler(service.New(repo, tokens, bus), tokens, bus, slog.New(slog.NewTextHandler(io.Discard, nil)))
	register := func(email string) string {
		r := performJSON(t, handler, "POST", "/api/v1/auth/register", "", map[string]any{"name": "Explorer", "email": email, "password": "safe-password-123"})
		var auth struct{ Data struct{ Token string } }
		if err := json.Unmarshal(r.Body.Bytes(), &auth); err != nil || r.Code != 201 {
			t.Fatal(r.Body.String())
		}
		return auth.Data.Token
	}
	token := register("explorer@example.com")
	other := register("otherexplorer@example.com")
	r := performJSON(t, handler, "POST", "/api/v1/explore/letter", token, map[string]any{"id": "letter-test-http-0001", "title": "Future", "body": "SECRET-LETTER", "unlock_at": time.Now().Add(time.Hour)})
	if r.Code != 201 || strings.Contains(r.Body.String(), "SECRET-LETTER") {
		t.Fatal(r.Code, r.Body.String())
	}
	r = performJSON(t, handler, "GET", "/api/v1/explore", token, nil)
	if r.Code != 200 || strings.Contains(r.Body.String(), "SECRET-LETTER") {
		t.Fatal(r.Body.String())
	}
	r = performJSON(t, handler, "GET", "/api/v1/explore", "", nil)
	if r.Code != 401 {
		t.Fatal(r.Code)
	}
	r = performJSON(t, handler, "GET", "/api/v1/explore", other, nil)
	if r.Code != 200 || strings.Contains(r.Body.String(), "Future") {
		t.Fatal(r.Body.String())
	}
	r = performJSON(t, handler, "PUT", "/api/v1/explore/letter-test-http-0001/completion", other, map[string]any{})
	if r.Code != 404 {
		t.Fatal(r.Code)
	}
	r = performJSON(t, handler, "POST", "/api/v1/explore/challenge", token, map[string]any{"id": "challenge-test-http-0001", "minutes": 15, "budget": 0, "place": "indoor"})
	if r.Code != 201 {
		t.Fatal(r.Body.String())
	}
	r = performJSON(t, handler, "PUT", "/api/v1/explore/challenge-test-http-0001/completion", token, map[string]any{"reflection": "lovely"})
	if r.Code != 200 || !strings.Contains(r.Body.String(), "lovely") {
		t.Fatal(r.Body.String())
	}
}
func TestTimelineCheckinHTTP(t *testing.T) {
	repo := store.NewMemory()
	bus := event.NewBus()
	tokens := security.NewTokenManager("integration-test-secret-long-enough", "test", time.Hour)
	handler := NewHandler(service.New(repo, tokens, bus), tokens, bus, slog.New(slog.NewTextHandler(io.Discard, nil)))
	register := func(email string) string {
		response := performJSON(t, handler, "POST", "/api/v1/auth/register", "", map[string]any{"name": "Visitor", "email": email, "password": "safe-password-123"})
		var auth struct{ Data struct{ Token string } }
		if err := json.Unmarshal(response.Body.Bytes(), &auth); err != nil || response.Code != 201 {
			t.Fatal(response.Code, response.Body.String())
		}
		return auth.Data.Token
	}
	owner, other := register("checkin-owner@example.test"), register("checkin-other@example.test")
	const id = "place-checkin-http-0001"
	path := "/api/v1/timeline/checkins/" + id
	const timeline = "/api/v1/timeline?month=2026-01&kind=checkin&offset=480"
	input := map[string]any{"id": id, "title": "湖边散步", "place": "武汉", "date": "2026-01-01", "offset": 480,
		"body": "骑车到绿道", "location": map[string]any{"lat": 30.57, "lng": 114.38, "coordinate": "gcj02"}}
	for range 2 {
		response := performJSON(t, handler, "POST", "/api/v1/explore/checkin", owner, input)
		if response.Code != 201 {
			t.Fatal(response.Code, response.Body.String())
		}
	}
	read := func(token string) service.TimelineResult {
		response := performJSON(t, handler, "GET", timeline, token, nil)
		var payload struct{ Data service.TimelineResult }
		if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil || response.Code != 200 {
			t.Fatal(response.Code, response.Body.String())
		}
		return payload.Data
	}
	data := read(owner)
	if data.Total != 1 || data.ActiveDays != 1 || data.Items[0].Checkin.Date != "2026-01-01" ||
		data.Items[0].Checkin.Location == nil || data.Items[0].Checkin.Location.Longitude != 114.38 {
		t.Fatalf("unexpected timeline: %+v", data)
	}
	if read(other).Total != 0 {
		t.Fatal("private check-in appeared for the wrong user")
	}
	for _, method := range []string{"PUT", "DELETE"} {
		if response := performJSON(t, handler, method, path, other, input); response.Code != 404 {
			t.Fatal(method, response.Code, response.Body.String())
		}
	}
	input["location"] = map[string]any{"lng": 181, "coordinate": "gcj02"}
	if response := performJSON(t, handler, "PUT", path, owner, input); response.Code != 400 {
		t.Fatal(response.Code, response.Body.String())
	}
	input["location"], input["body"] = nil, "沿湖骑车"
	if response := performJSON(t, handler, "PUT", path, owner, input); response.Code != 200 {
		t.Fatal(response.Code, response.Body.String())
	}
	if edited := read(owner).Items[0].Checkin; edited.Location != nil || edited.Notes != "沿湖骑车" {
		t.Fatalf("unexpected edit: %+v", edited)
	}
	if response := performJSON(t, handler, "DELETE", path, owner, nil); response.Code != 204 || read(owner).Total != 0 {
		t.Fatal(response.Code, response.Body.String())
	}
}
