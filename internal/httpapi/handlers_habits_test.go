package httpapi

import (
	"encoding/json"
	"github.com/example/studyflow/internal/event"
	"github.com/example/studyflow/internal/security"
	"github.com/example/studyflow/internal/service"
	"github.com/example/studyflow/internal/store"
	"io"
	"log/slog"
	"testing"
	"time"
)

func TestHabitHTTP(t *testing.T) {
	repo := store.NewMemory()
	bus := event.NewBus()
	tokens := security.NewTokenManager("integration-test-secret-long-enough", "test", time.Hour)
	handler := NewHandler(service.New(repo, tokens, bus), tokens, bus, slog.New(slog.NewTextHandler(io.Discard, nil)))
	register := func(email string) string {
		t.Helper()
		r := performJSON(t, handler, "POST", "/api/v1/auth/register", "", map[string]any{"name": "Habit user", "email": email, "password": "safe-password-123"})
		var body struct{ Data struct{ Token string } }
		if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil || r.Code != 201 || body.Data.Token == "" {
			t.Fatalf("register: %s", r.Body.String())
		}
		return body.Data.Token
	}
	token := register("habit@example.com")
	other := register("other-habit@example.com")
	input := map[string]any{"id": "df7bf838b9234fde8971ce82ba1756d3", "title": "Read"}
	r := performJSON(t, handler, "POST", "/api/v1/habits", token, input)
	var body struct{ Data service.HabitView }
	if err := json.Unmarshal(r.Body.Bytes(), &body); err != nil || r.Code != 201 {
		t.Fatalf("create: %s", r.Body.String())
	}
	path := "/api/v1/habits/" + body.Data.ID
	for _, tc := range []struct {
		method, path, token string
		body                any
		want                int
	}{
		{"GET", "/api/v1/habits", "", nil, 401},
		{"POST", "/api/v1/habits", token, input, 201},
		{"POST", "/api/v1/habits", other, input, 409},
		{"PUT", path + "/checkins/" + body.Data.Today, token, map[string]any{}, 400},
		{"PUT", path + "/checkins/" + body.Data.Today, other, map[string]any{"checked": true}, 404},
		{"PUT", path + "/checkins/" + body.Data.Today, token, map[string]any{"checked": true}, 200},
		{"PUT", path + "/checkins/" + body.Data.Today, token, map[string]any{"checked": true, "failed": true}, 400},
		{"PATCH", path, other, map[string]any{"title": "changed"}, 404},
		{"PATCH", path, token, map[string]any{"title": " "}, 400},
		{"PATCH", path, token, map[string]any{"title": "Read for ten minutes", "description": "Any book"}, 200},
		{"PATCH", path + "/archive", token, map[string]any{}, 400},
		{"PATCH", path + "/archive", token, map[string]any{"archived": true}, 200},
		{"PATCH", path + "/archive", token, map[string]any{"archived": false}, 200},
		{"GET", "/api/v1/habits", token, nil, 200},
	} {
		r := performJSON(t, handler, tc.method, tc.path, tc.token, tc.body)
		if r.Code != tc.want {
			t.Errorf("%s %s: %d want %d: %s", tc.method, tc.path, r.Code, tc.want, r.Body.String())
		}
	}
	r = performJSON(t, handler, "GET", "/api/v1/habits", token, nil)
	var final struct{ Data []service.HabitView }
	if err := json.Unmarshal(r.Body.Bytes(), &final); err != nil || len(final.Data) != 1 || final.Data[0].Total != 1 || final.Data[0].Title != "Read for ten minutes" || final.Data[0].Today != body.Data.Today {
		t.Fatal(r.Body.String())
	}
	r = performJSON(t, handler, "PUT", path+"/checkins/"+body.Data.Today, token, map[string]any{"checked": false, "failed": true})
	if r.Code != 200 {
		t.Fatal(r.Body.String())
	}
	r = performJSON(t, handler, "GET", "/api/v1/habits", token, nil)
	if err := json.Unmarshal(r.Body.Bytes(), &final); err != nil || len(final.Data) != 1 || final.Data[0].Total != 0 || len(final.Data[0].FailedDates) != 1 || final.Data[0].FailedDates[0] != body.Data.Today {
		t.Fatal(r.Body.String())
	}
}
