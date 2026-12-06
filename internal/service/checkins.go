package service

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/example/studyflow/internal/domain"
)

type CheckinLocationInput struct {
	Latitude   *float64 `json:"lat"`
	Longitude  *float64 `json:"lng"`
	Coordinate string   `json:"coordinate"`
}

func (s *Service) ListCheckins(ctx context.Context, user string) ([]TimelineCheckin, error) {
	items, err := s.repo.ListExplorations(ctx, user)
	if err != nil {
		return nil, err
	}
	checkins := make([]TimelineCheckin, 0)
	for _, item := range items {
		if item.Kind == "checkin" {
			checkins = append(checkins, checkinView(item))
		}
	}
	return checkins, nil
}

func setCheckinFields(entry *domain.Exploration, in ExploreInput, now time.Time) error {
	title, city, notes := strings.TrimSpace(in.Title), strings.TrimSpace(in.Place), strings.TrimSpace(in.Body)
	if title == "" || utf8.RuneCountInString(title) > 100 || utf8.RuneCountInString(city) > 60 || utf8.RuneCountInString(notes) > 1000 {
		return fmt.Errorf("%w: 地点最多 100 字，城市最多 60 字，备注最多 1000 字", domain.ErrInvalidInput)
	}
	day, err := time.Parse("2006-01-02", in.Date)
	if err != nil || day.Year() == 0 || in.Offset < -840 || in.Offset > 840 ||
		in.Date > now.In(time.FixedZone("checkin", in.Offset*60)).Format("2006-01-02") {
		return fmt.Errorf("%w: 请选择今天或更早的到访日期", domain.ErrInvalidInput)
	}
	if point := in.Location; point != nil {
		if point.Latitude == nil || point.Longitude == nil || math.IsNaN(*point.Latitude) || math.IsNaN(*point.Longitude) ||
			math.Abs(*point.Latitude) > 90 || math.Abs(*point.Longitude) > 180 ||
			(point.Coordinate != "gcj02" && point.Coordinate != "wgs84") {
			return fmt.Errorf("%w: 无效的地图坐标", domain.ErrInvalidInput)
		}
		entry.Location = &domain.CheckinLocation{Latitude: *point.Latitude, Longitude: *point.Longitude, Coordinate: point.Coordinate}
	}
	entry.Title, entry.Place, entry.Body, entry.Date = title, city, notes, in.Date
	return nil
}

func (s *Service) UpdateCheckin(ctx context.Context, user, id string, in ExploreInput) (domain.Exploration, error) {
	entry := domain.Exploration{ID: id, UserID: user, Kind: "checkin"}
	if err := setCheckinFields(&entry, in, s.now()); err != nil {
		return domain.Exploration{}, err
	}
	return s.repo.UpdateCheckin(ctx, entry)
}

func (s *Service) DeleteCheckin(ctx context.Context, user, id string) error {
	return s.repo.DeleteCheckin(ctx, user, id)
}
