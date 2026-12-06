package chatgpt

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestDestinationRecommendationUsesLiveSearchAndConfiguredModel(t *testing.T) {
	const credential = "fixture-key"
	const model = "fixture-model"
	const source = "https://city.example/park"
	const valid = `{"places":[{"name":"城北公园","area":"市北","reason":"适合半天散步","note":"出发前核对开放时间","sources":[1]}]}`
	input := DestinationRequest{Area: " 城市 ", Date: "2026-12-05", Duration: "半天", Preference: "散步"}
	for _, tc := range []struct {
		name, hits, answer string
		want               error
		invalid            bool
	}{
		{"grounded", `[{"link":"` + source + `","title":"官方公园介绍","content":"市北的城北公园适合散步"}]`, valid, nil, false},
		{"no usable source", `[{"link":"javascript:alert(1)","title":"坏链接","content":"摘要"}]`, "", ErrDestinationEmpty, false},
		{"invented citation", `[{"link":"` + source + `","title":"官方介绍","content":"城北公园"}]`, strings.Replace(valid, "[1]", "[2]", 1), nil, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			b := NewBigModel(credential, model)
			calls := 0
			b.client.Transport = mealTransport(func(r *http.Request) (*http.Response, error) {
				calls++
				if r.Header.Get("Authorization") != "Bearer "+credential {
					t.Fatal("expected server-side credential")
				}
				var payload map[string]any
				if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
					t.Fatal(err)
				}
				if calls == 1 {
					if r.URL.String() != destinationSearchEndpoint || !strings.Contains(payload["search_query"].(string), input.Date) {
						t.Fatal("first request should search for this trip")
					}
					return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"search_result":` + tc.hits + `}`))}, nil
				}
				if r.URL.String() != bigModelEndpoint || payload["model"] != model ||
					!strings.Contains(payload["messages"].([]any)[1].(map[string]any)["content"].(string), "城北公园") {
					t.Fatal("second request should send search evidence to the configured model")
				}
				body, _ := json.Marshal(map[string]any{"choices": []any{
					map[string]any{"finish_reason": "stop", "message": map[string]string{"content": tc.answer}},
				}})
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(string(body)))}, nil
			})
			out, err := b.RecommendDestinations(context.Background(), input)
			switch {
			case tc.want != nil:
				if !errors.Is(err, tc.want) || calls != 1 {
					t.Fatalf("got %v (%d requests)", err, calls)
				}
			case tc.invalid:
				if err == nil || len(out.Places) != 0 {
					t.Fatal("unknown source reference was accepted")
				}
			default:
				if err != nil || calls != 2 || len(out.Places) != 1 || out.Places[0].Sources[0].URL != source || out.SearchedAt.IsZero() {
					t.Fatalf("invalid grounded result: %+v, %v", out, err)
				}
			}
		})
	}
}
