package config

import (
	"testing"
	"time"
)

func TestTokenTTL(t *testing.T) {
	for _, tc := range []struct {
		name  string
		value string
		want  time.Duration
	}{
		{name: "default", want: 30 * 24 * time.Hour},
		{name: "configured", value: "12h", want: 12 * time.Hour},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("TOKEN_TTL", tc.value)
			cfg, err := Load()
			if err != nil {
				t.Fatal(err)
			}
			if cfg.TokenTTL != tc.want {
				t.Fatalf("TokenTTL = %s, want %s", cfg.TokenTTL, tc.want)
			}
		})
	}
}
