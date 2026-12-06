package service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/example/studyflow/internal/domain"
)

const classicsCacheFile = "classics-online.json"
const classicsFileLimit = 2 << 20
const classicsPageSize = 12

type classicsSource struct {
	Name, Path, Dynasty, Genre string
}

var classicsSources = []classicsSource{
	{"唐诗三百首", "全唐诗/唐诗三百首.json", "唐", "诗"},
	{"宋词三百首", "宋词/宋词三百首.json", "宋", "词"},
	{"古文观止", "蒙学/guwenguanzhi.json", "", "古文"},
	{"论语", "论语/lunyu.json", "先秦", "语录"},
}

var classicsHTTPClient = &http.Client{
	Timeout:       9 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

type onlineClassicsCollection struct {
	Path      string                 `json:"path"`
	FetchedAt time.Time              `json:"fetched_at"`
	Works     []domain.ClassicalWork `json:"works"`
}

type ClassicalDiscovery struct {
	Items      []domain.ClassicalWork `json:"items"`
	Day        string                 `json:"day"`
	Total      int                    `json:"total"`
	NextOffset int                    `json:"next_offset"`
	Stale      bool                   `json:"stale"`
}

func (s *Service) loadOnlineClassicsCache() {
	if raw, err := s.readReadingCache(classicsCacheFile, 4*classicsFileLimit); err == nil {
		var cached []onlineClassicsCollection
		if json.Unmarshal(raw, &cached) == nil {
			s.classicsOnline = cached
		}
	}
}

func (s *Service) DiscoverClassics(ctx context.Context, query, dynasty, genre string, offset int, favorites map[string]bool) (ClassicalDiscovery, error) {
	if offset < 0 || offset > 2000 || utf8.RuneCountInString(query) > 100 {
		return ClassicalDiscovery{}, domain.ErrInvalidInput
	}
	s.refreshClassics(ctx)
	s.classicsMu.RLock()
	works := append([]onlineClassicsCollection(nil), s.classicsOnline...)
	s.classicsMu.RUnlock()

	now := s.now()
	day := now.In(time.FixedZone("CST", 8*3600)).Format("2006-01-02")
	result := ClassicalDiscovery{Day: day, Items: []domain.ClassicalWork{}, Stale: len(works) < len(classicsSources)}
	if len(works) == 0 {
		return result, ErrClassicsUnavailable
	}
	query = strings.ToLower(strings.TrimSpace(query))
	items := make([]domain.ClassicalWork, 0)
	for _, group := range works {
		result.Stale = result.Stale || now.Sub(group.FetchedAt) >= 24*time.Hour
		for _, work := range group.Works {
			if (favorites != nil && !favorites[work.ID]) || (dynasty != "" && dynasty != work.Dynasty) || (genre != "" && genre != work.Genre) {
				continue
			}
			if query == "" || strings.Contains(strings.ToLower(work.Title+" "+work.Author+" "+work.Collection+" "+strings.Join(work.Text, " ")), query) {
				items = append(items, work)
			}
		}
	}
	sort.Slice(items, func(i, j int) bool { return items[i].ID < items[j].ID })
	date, _ := time.Parse("2006-01-02", day)
	rand.New(rand.NewSource(date.Unix())).Shuffle(len(items), func(i, j int) { items[i], items[j] = items[j], items[i] })
	result.Total = len(items)
	if offset < len(items) {
		end := min(len(items), offset+classicsPageSize)
		result.Items = items[offset:end]
		if end < len(items) {
			result.NextOffset = end
		}
	}
	return result, nil
}

var ErrClassicsUnavailable = errors.New("在线古诗文暂不可用")

func (s *Service) refreshClassics(ctx context.Context) {
	s.classicsMu.Lock()
	now := s.now()
	fresh := len(s.classicsOnline) == len(classicsSources)
	for _, group := range s.classicsOnline {
		fresh = fresh && now.Sub(group.FetchedAt) < 24*time.Hour
	}
	if fresh {
		s.classicsMu.Unlock()
		return
	}
	if loading := s.classicsLoading; loading != nil {
		s.classicsMu.Unlock()
		select {
		case <-loading:
		case <-ctx.Done():
		}
		return
	}
	if now.Sub(s.classicsAttempt) < time.Minute {
		s.classicsMu.Unlock()
		return
	}
	s.classicsAttempt = now
	loading := make(chan struct{})
	s.classicsLoading = loading
	collections := append([]onlineClassicsCollection(nil), s.classicsOnline...)
	s.classicsMu.Unlock()

	next := make(chan onlineClassicsCollection, len(classicsSources))
	for _, source := range classicsSources {
		go func(source classicsSource) {
			works := fetchClassics(ctx, source)
			next <- onlineClassicsCollection{source.Path, now, works}
		}(source)
	}
	updated := false
	for range classicsSources {
		group := <-next
		if len(group.Works) == 0 {
			continue
		}
		updated = true
		found := false
		for i := range collections {
			if collections[i].Path == group.Path {
				collections[i], found = group, true
				break
			}
		}
		if !found {
			collections = append(collections, group)
		}
	}
	if updated {
		if raw, err := json.Marshal(collections); err == nil {
			_ = s.writeReadingCache(classicsCacheFile, raw)
		}
	}
	s.classicsMu.Lock()
	s.classicsOnline = collections
	s.classicsLoading = nil
	close(loading)
	s.classicsMu.Unlock()
}

type sourceClassic struct {
	ID         string   `json:"id"`
	Title      string   `json:"title"`
	Chapter    string   `json:"chapter"`
	Rhythmic   string   `json:"rhythmic"`
	Author     string   `json:"author"`
	Paragraphs []string `json:"paragraphs"`
}

func fetchClassics(ctx context.Context, source classicsSource) []domain.ClassicalWork {
	rawURL := url.URL{Scheme: "https", Host: "raw.githubusercontent.com", Path: "/chinese-poetry/chinese-poetry/master/" + source.Path}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL.String(), nil)
	if err != nil {
		return nil
	}
	resp, err := classicsHTTPClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, classicsFileLimit+1))
	if err != nil || len(data) > classicsFileLimit {
		return nil
	}
	return decodeOnlineClassics(data, source)
}

func decodeOnlineClassics(data []byte, source classicsSource) []domain.ClassicalWork {
	sourcePage := url.URL{Scheme: "https", Host: "github.com", Path: "/chinese-poetry/chinese-poetry/blob/master/" + source.Path}
	var works []domain.ClassicalWork
	seen := make(map[string]bool)
	add := func(row sourceClassic, dynasty string) {
		var paragraphs []string
		for _, line := range row.Paragraphs {
			if line = strings.TrimSpace(line); line != "" {
				paragraphs = append(paragraphs, line)
			}
		}
		if len(paragraphs) == 0 || len(strings.Join(paragraphs, "")) > 32000 {
			return
		}
		title := strings.TrimSpace(row.Title + row.Chapter + row.Rhythmic)
		if title == "" {
			return
		}
		author := strings.TrimSpace(row.Author)
		if author == "" && source.Genre == "语录" {
			author = "孔子弟子及再传弟子"
		}
		key := row.ID
		if key == "" {
			key = title + "\x00" + author
			if row.Rhythmic != "" {
				key += "\x00" + paragraphs[0]
				title += " · " + strings.SplitN(strings.SplitN(paragraphs[0], "，", 2)[0], "。", 2)[0]
			}
		}
		digest := sha256.Sum256([]byte(source.Path + "\x00" + key))
		id := fmt.Sprintf("online-%x", digest[:12])
		if !seen[id] {
			seen[id] = true
			works = append(works, domain.ClassicalWork{ID: id, Title: title, Author: author, Dynasty: dynasty, Genre: source.Genre,
				Text: paragraphs, Collection: source.Name, SourceURL: sourcePage.String()})
		}
	}
	if source.Genre == "古文" {
		var collection struct {
			Content []struct {
				Title   string          `json:"title"`
				Content []sourceClassic `json:"content"`
			} `json:"content"`
		}
		if json.Unmarshal(data, &collection) == nil {
			for _, volume := range collection.Content {
				dynasty := "古代"
				for _, pair := range [][2]string{{"周", "先秦"}, {"秦", "秦"}, {"漢", "汉"}, {"汉", "汉"}, {"唐", "唐"}, {"宋", "宋"}, {"明", "明"}} {
					if strings.Contains(volume.Title, pair[0]) {
						dynasty = pair[1]
						break
					}
				}
				for _, work := range volume.Content {
					add(work, dynasty)
				}
			}
		}
	} else {
		var rows []sourceClassic
		if json.Unmarshal(data, &rows) == nil {
			for _, row := range rows {
				add(row, source.Dynasty)
			}
		}
	}
	return works
}
