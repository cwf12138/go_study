package store

import (
	"context"
	"fmt"
	"github.com/example/studyflow/internal/domain"
	"slices"
	"sort"
	"time"
)

func cloneHabit(h domain.Habit) domain.Habit {
	h.FailedDates = append([]string{}, h.FailedDates...)
	h.Checkins = append([]string{}, h.Checkins...)
	return h
}
func (m *Memory) CreateHabit(_ context.Context, h domain.Habit) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.habits[h.ID]; ok {
		return domain.ErrConflict
	}
	count := 0
	for _, item := range m.habits {
		if item.UserID == h.UserID {
			count++
		}
	}
	if count >= 200 {
		return fmt.Errorf("%w: 最多保留 200 个习惯", domain.ErrInvalidInput)
	}
	m.habits[h.ID] = cloneHabit(h)
	return nil
}
func (m *Memory) HabitByID(_ context.Context, id string) (domain.Habit, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	h, ok := m.habits[id]
	if !ok {
		return domain.Habit{}, domain.ErrNotFound
	}
	return cloneHabit(h), nil
}

func (m *Memory) EditHabit(_ context.Context, user, id, title, description string, now time.Time) (domain.Habit, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	habit, ok := m.habits[id]
	if !ok || habit.UserID != user {
		return domain.Habit{}, domain.ErrNotFound
	}
	habit.Title, habit.Description, habit.UpdatedAt = title, description, now
	m.habits[id] = habit
	return cloneHabit(habit), nil
}
func (m *Memory) ListHabits(_ context.Context, user string) ([]domain.Habit, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	items := []domain.Habit{}
	for _, h := range m.habits {
		if h.UserID == user {
			items = append(items, cloneHabit(h))
		}
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].CreatedAt.Equal(items[j].CreatedAt) {
			return items[i].ID < items[j].ID
		}
		return items[i].CreatedAt.Before(items[j].CreatedAt)
	})
	return items, nil
}
func (m *Memory) SetHabitArchived(_ context.Context, user, id string, archived bool, now time.Time) (domain.Habit, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	h, ok := m.habits[id]
	if !ok || h.UserID != user {
		return domain.Habit{}, domain.ErrNotFound
	}
	h.Archived = archived
	h.UpdatedAt = now
	m.habits[id] = h
	return cloneHabit(h), nil
}

// Read/modify/write is atomic, including the archive check; concurrent days cannot overwrite one another.
func (m *Memory) SetHabitCheck(_ context.Context, user, id, date string, checked, failed bool, now time.Time) (domain.Habit, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	h, ok := m.habits[id]
	if !ok || h.UserID != user {
		return domain.Habit{}, domain.ErrNotFound
	}
	if h.Archived {
		return domain.Habit{}, fmt.Errorf("%w: 请先恢复已归档习惯", domain.ErrInvalidState)
	}
	h = cloneHabit(h)
	if checked && failed {
		return domain.Habit{}, domain.ErrInvalidInput
	}
	update := func(days []string, include bool) []string {
		days = slices.DeleteFunc(days, func(d string) bool { return d == date })
		if include {
			days = append(days, date)
			sort.Strings(days)
		}
		return days
	}
	h.Checkins = update(h.Checkins, checked)
	h.FailedDates = update(h.FailedDates, failed)
	h.UpdatedAt = now
	m.habits[id] = h
	return cloneHabit(h), nil
}
