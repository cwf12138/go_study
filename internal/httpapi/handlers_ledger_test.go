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

func TestLedgerHTTP(t *testing.T) {
	bus := event.NewBus()
	tokens := security.NewTokenManager("ledger-integration-test-secret", "test", time.Hour)
	handler := NewHandler(service.New(store.NewMemory(), tokens, bus), tokens, bus, slog.New(slog.NewTextHandler(io.Discard, nil)))
	register := func(email string) string {
		r := performJSON(t, handler, "POST", "/api/v1/auth/register", "", map[string]any{"name": "Ledger", "email": email, "password": "safe-password-123"})
		var auth struct{ Data struct{ Token string } }
		if err := json.Unmarshal(r.Body.Bytes(), &auth); err != nil || r.Code != 201 {
			t.Fatal(r.Body.String())
		}
		return auth.Data.Token
	}
	alice, bob := register("ledger-alice@example.com"), register("ledger-bob@example.com")
	body := map[string]any{"kind": "expense", "amount": 1234, "date": "2026-09-22", "category": "餐饮", "account": "现金", "note": "private-lunch", "revision": 0}
	if r := performJSON(t, handler, "PUT", "/api/v1/ledger/entry-00000001", alice, body); r.Code != 200 {
		t.Fatal(r.Body.String())
	}
	if r := performJSON(t, handler, "GET", "/api/v1/ledger", bob, nil); r.Code != 200 || strings.Contains(r.Body.String(), "private-lunch") {
		t.Fatal(r.Body.String())
	}
	if r := performJSON(t, handler, "GET", "/api/v1/ledger", "", nil); r.Code != 401 {
		t.Fatal(r.Code)
	}
	body["amount"] = 1.5
	if r := performJSON(t, handler, "PUT", "/api/v1/ledger/entry-00000002", alice, body); r.Code != 400 {
		t.Fatal("fractional fen accepted", r.Code)
	}
	body["amount"] = 999
	if r := performJSON(t, handler, "PUT", "/api/v1/ledger/entry-00000001", alice, body); r.Code != 409 {
		t.Fatal("missing revision check", r.Code)
	}

	day := map[string]any{"kind": "balance", "date": "2026-09-23", "balances": []any{map[string]any{"name": "微信", "amount": 0}, map[string]any{"name": "信用卡", "amount": -1234}}}
	path := "/api/v1/ledger/balance-2026-09-23"
	for i := 0; i < 2; i++ {
		r := performJSON(t, handler, "PUT", path, alice, day)
		var got struct {
			Data struct {
				Amount   int64
				Revision int
			}
		}
		if r.Code != 200 || json.Unmarshal(r.Body.Bytes(), &got) != nil || got.Data.Amount != -1234 || got.Data.Revision != 1 {
			t.Fatal(r.Body.String())
		}
	}
	if r := performJSON(t, handler, "GET", "/api/v1/ledger", bob, nil); strings.Contains(r.Body.String(), "信用卡") {
		t.Fatal("balance leaked")
	}
	day["balances"] = []any{map[string]any{"name": "微信", "amount": 100}, map[string]any{"name": " 微信 ", "amount": 0}}
	if r := performJSON(t, handler, "PUT", path, alice, day); r.Code != 400 {
		t.Fatal("duplicate accepted")
	}
	day["balances"] = []any{map[string]any{"name": "现金", "amount": 123}}
	if r := performJSON(t, handler, "PUT", path, alice, day); r.Code != 409 {
		t.Fatal("stale write")
	}
	day["revision"] = 1
	if r := performJSON(t, handler, "PUT", path, alice, day); r.Code != 200 {
		t.Fatal(r.Body.String())
	}
}
