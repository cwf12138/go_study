package service

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
	_ "time/tzdata"
	"unicode/utf8"

	"github.com/example/studyflow/internal/domain"
	"github.com/example/studyflow/internal/platform"
)

type CreateHabitInput struct {
	ID           string `json:"id"`
	Title        string `json:"title"`
	Description  string `json:"description"`
	Icon         string `json:"icon"`
	TimeZone     string `json:"time_zone"`
	WeeklyTarget int    `json:"weekly_target"`
}

type EditHabitInput struct {
	Title       string `json:"title"`
	Description string `json:"description"`
}

var habitRequestID = regexp.MustCompile(`^[a-f0-9]{32}$`)

func habitDetails(title, description string) (EditHabitInput, error) {
	details := EditHabitInput{Title: strings.TrimSpace(title), Description: strings.TrimSpace(description)}
	if details.Title == "" || utf8.RuneCountInString(details.Title) > 80 || utf8.RuneCountInString(details.Description) > 300 {
		return details, fmt.Errorf("%w: 名称须为 1–80 字，说明不超过 300 字", domain.ErrInvalidInput)
	}
	return details, nil
}

type HabitView struct {
	domain.Habit
	Today           string `json:"today"`
	CurrentStreak   int    `json:"current_streak"`
	LongestStreak   int    `json:"longest_streak"`
	Total           int    `json:"total"`
	WeekCompleted   int    `json:"week_completed"`
	RecentCompleted int    `json:"recent_completed"`
	RecentDays      int    `json:"recent_days"`
}

func (s *Service) CreateHabit(ctx context.Context, user string, in CreateHabitInput) (HabitView, error) {
	details, err := habitDetails(in.Title, in.Description)
	if err != nil {
		return HabitView{}, err
	}
	id := in.ID
	if id == "" {
		id = platform.NewID()
	} else if !habitRequestID.MatchString(id) {
		return HabitView{}, fmt.Errorf("%w: 无效的任务标识", domain.ErrInvalidInput)
	}
	if in.TimeZone == "" {
		in.TimeZone = "Asia/Shanghai"
	}
	if in.WeeklyTarget == 0 {
		in.WeeklyTarget = 7
	}
	if in.WeeklyTarget < 1 || in.WeeklyTarget > 7 {
		return HabitView{}, fmt.Errorf("%w: 每周目标须为 1–7 天", domain.ErrInvalidInput)
	}
	zone, err := time.LoadLocation(in.TimeZone)
	if err != nil || in.TimeZone == "Local" {
		return HabitView{}, fmt.Errorf("%w: 无效时区", domain.ErrInvalidInput)
	}
	if in.Icon == "" {
		in.Icon = "read"
	}
	switch in.Icon {
	case "read", "move", "listen", "write", "water":
	default:
		return HabitView{}, fmt.Errorf("%w: 无效图标", domain.ErrInvalidInput)
	}
	now := s.now().UTC()
	h := domain.Habit{ID: id, UserID: user, Title: details.Title, Description: details.Description, Icon: in.Icon, TimeZone: in.TimeZone, StartDate: now.In(zone).Format("2006-01-02"), Checkins: []string{}, CreatedAt: now, UpdatedAt: now}
	h.WeeklyTarget = in.WeeklyTarget
	if err := s.repo.CreateHabit(ctx, h); err != nil {
		if in.ID != "" && errors.Is(err, domain.ErrConflict) {
			old, lookupErr := s.repo.HabitByID(ctx, id)
			if lookupErr == nil && old.UserID == user && old.Title == h.Title && old.Description == h.Description && old.Icon == h.Icon && old.TimeZone == h.TimeZone && old.WeeklyTarget == h.WeeklyTarget {
				return habitView(old, now), nil
			}
		}
		return HabitView{}, err
	}
	return habitView(h, now), nil
}

func (s *Service) EditHabit(ctx context.Context, user, id string, in EditHabitInput) (HabitView, error) {
	details, err := habitDetails(in.Title, in.Description)
	if err != nil {
		return HabitView{}, err
	}
	now := s.now().UTC()
	habit, err := s.repo.EditHabit(ctx, user, id, details.Title, details.Description, now)
	if err != nil {
		return HabitView{}, err
	}
	return habitView(habit, now), nil
}
func (s *Service) ListHabits(ctx context.Context, user string) ([]HabitView, error) {
	items, err := s.repo.ListHabits(ctx, user)
	if err != nil {
		return nil, err
	}
	result := make([]HabitView, 0, len(items))
	now := s.now()
	for _, h := range items {
		result = append(result, habitView(h, now))
	}
	return result, nil
}
func (s *Service) CheckHabit(ctx context.Context, user, id, date string, checked bool) (HabitView, error) {
	return s.RecordHabit(ctx, user, id, date, checked, false)
}
func (s *Service) RecordHabit(ctx context.Context, user, id, date string, checked, failed bool) (HabitView, error) {
	h, err := s.repo.HabitByID(ctx, id)
	if err != nil {
		return HabitView{}, err
	}
	if h.UserID != user {
		return HabitView{}, domain.ErrNotFound
	}
	zone, err := time.LoadLocation(h.TimeZone)
	if err != nil {
		return HabitView{}, fmt.Errorf("%w: 习惯时区无效", domain.ErrInvalidInput)
	}
	d, err := time.Parse("2006-01-02", date)
	now := s.now()
	if err != nil || d.Format("2006-01-02") != date || date < h.StartDate || date > now.In(zone).Format("2006-01-02") {
		return HabitView{}, fmt.Errorf("%w: 只能记录创建日起至今天的日期", domain.ErrInvalidInput)
	}
	h, err = s.repo.SetHabitCheck(ctx, user, id, date, checked, failed, now.UTC())
	if err != nil {
		return HabitView{}, err
	}
	return habitView(h, now), nil
}
func (s *Service) ArchiveHabit(ctx context.Context, user, id string, archived bool) (HabitView, error) {
	h, err := s.repo.SetHabitArchived(ctx, user, id, archived, s.now().UTC())
	if err != nil {
		return HabitView{}, err
	}
	return habitView(h, s.now()), nil
}
func habitView(h domain.Habit, now time.Time) HabitView {
	zone, err := time.LoadLocation(h.TimeZone)
	if err != nil {
		zone = time.UTC
	}
	today := now.In(zone).Format("2006-01-02")
	if h.FailedDates == nil {
		h.FailedDates = []string{}
	}
	v := HabitView{Habit: h, Today: today}
	if v.WeeklyTarget == 0 {
		v.WeeklyTarget = 7
	}
	day, _ := time.Parse("2006-01-02", today)
	weekStart := day.AddDate(0, 0, -(int(day.Weekday())+6)%7).Format("2006-01-02")
	recentStart := day.AddDate(0, 0, -13).Format("2006-01-02")
	if h.StartDate > recentStart {
		recentStart = h.StartDate
	}
	start, parseErr := time.Parse("2006-01-02", recentStart)
	if parseErr == nil && !start.After(day) {
		v.RecentDays = int(day.Sub(start).Hours()/24) + 1
	}
	dates := append([]string{}, h.Checkins...)
	sort.Strings(dates)
	seen := map[string]bool{}
	run := 0
	previous := ""
	for _, key := range dates {
		d, err := time.Parse("2006-01-02", key)
		if err != nil || key > today || seen[key] {
			continue
		}
		seen[key] = true
		v.Total++
		if key >= weekStart {
			v.WeekCompleted++
		}
		if key >= recentStart {
			v.RecentCompleted++
		}
		if previous == d.AddDate(0, 0, -1).Format("2006-01-02") {
			run++
		} else {
			run = 1
		}
		if run > v.LongestStreak {
			v.LongestStreak = run
		}
		previous = key
	}
	d, _ := time.Parse("2006-01-02", today)
	if !seen[today] && !slices.Contains(h.FailedDates, today) {
		d = d.AddDate(0, 0, -1)
	}
	for seen[d.Format("2006-01-02")] {
		v.CurrentStreak++
		d = d.AddDate(0, 0, -1)
	}
	return v
}
