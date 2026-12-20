package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/example/studyflow/internal/domain"
	"github.com/example/studyflow/internal/event"
	"github.com/example/studyflow/internal/security"
	"github.com/example/studyflow/internal/service"
	"github.com/example/studyflow/internal/store"
)

func TestUpdateOwnName(t *testing.T) {
	repo := store.NewMemory()
	ctx := context.Background()
	tokens := security.NewTokenManager("profile-name-test-secret", "test", time.Hour)
	bus := event.NewBus()
	svc := service.New(repo, tokens, bus)
	alice, err := svc.Register(ctx, service.RegisterInput{Name: "Alice", Email: "alice@example.test", Password: "test-password-123"})
	if err != nil {
		t.Fatal(err)
	}
	bob, err := svc.Register(ctx, service.RegisterInput{Name: "Bob", Email: "bob@example.test", Password: "test-password-123"})
	if err != nil {
		t.Fatal(err)
	}
	handler := NewHandler(svc, tokens, bus, slog.New(slog.NewTextHandler(io.Discard, nil)))
	for _, tc := range []struct {
		token string
		input map[string]string
		code  int
	}{
		{"", map[string]string{"name": "新名字"}, http.StatusUnauthorized},
		{alice.Token, map[string]string{"name": " "}, http.StatusBadRequest},
		{alice.Token, map[string]string{"name": strings.Repeat("云", 41)}, http.StatusBadRequest},
		{alice.Token, map[string]string{"name": "姓名", "email": "another@example.test"}, http.StatusBadRequest},
		{alice.Token, map[string]string{"name": "  云上日记  "}, http.StatusOK},
	} {
		response := performJSON(t, handler, http.MethodPatch, "/api/v1/me", tc.token, tc.input)
		if response.Code != tc.code {
			t.Fatalf("status = %d, want %d: %s", response.Code, tc.code, response.Body.String())
		}
	}
	read := performJSON(t, handler, http.MethodGet, "/api/v1/me", alice.Token, nil)
	var body struct {
		Data domain.User `json:"data"`
	}
	if err := json.Unmarshal(read.Body.Bytes(), &body); err != nil || read.Code != http.StatusOK ||
		body.Data.Name != "云上日记" || body.Data.ID != alice.User.ID || body.Data.Email != alice.User.Email ||
		body.Data.Role != alice.User.Role || strings.Contains(read.Body.String(), alice.User.PasswordHash) {
		t.Fatalf("unexpected profile response: %d %s, decode: %v", read.Code, read.Body.String(), err)
	}
	if other, err := svc.User(ctx, bob.User.ID); err != nil || other.Name != "Bob" {
		t.Fatalf("other account changed: %v", err)
	}
	snapshot := filepath.Join(t.TempDir(), "state.json")
	if err := repo.SaveJSON(snapshot); err != nil {
		t.Fatal(err)
	}
	reopened := store.NewMemory()
	if err := reopened.LoadJSON(snapshot); err != nil {
		t.Fatal(err)
	}
	login, err := service.New(reopened, tokens, bus).Login(ctx, alice.User.Email, "test-password-123")
	if err != nil || login.User.Name != "云上日记" || login.User.ID != alice.User.ID {
		t.Fatalf("saved name or original login missing after reopening snapshot: %v", err)
	}
}
