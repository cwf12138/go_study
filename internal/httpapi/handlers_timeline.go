package httpapi

import (
	"net/http"
	"strconv"

	"github.com/example/studyflow/internal/service"
)

func (s *Server) listCheckins(w http.ResponseWriter, r *http.Request) {
	items, err := s.service.ListCheckins(r.Context(), claimsFromContext(r.Context()).Subject)
	if err != nil {
		writeError(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, envelope{"data": items})
}

func (s *Server) updateCheckin(w http.ResponseWriter, r *http.Request) {
	var input service.ExploreInput
	if err := decodeJSON(w, r, &input); err != nil {
		writeError(w, invalidJSON(err))
		return
	}
	result, err := s.service.UpdateCheckin(r.Context(), claimsFromContext(r.Context()).Subject, r.PathValue("id"), input)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, envelope{"data": result})
}

func (s *Server) deleteCheckin(w http.ResponseWriter, r *http.Request) {
	if err := s.service.DeleteCheckin(r.Context(), claimsFromContext(r.Context()).Subject, r.PathValue("id")); err != nil {
		writeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) timeline(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page := 1
	offset := 0
	var err error
	if q.Has("page") {
		page, err = strconv.Atoi(q.Get("page"))
		if err != nil {
			writeJSON(w, 400, envelope{"error": envelope{"message": "页码无效"}})
			return
		}
	}
	if q.Has("offset") {
		offset, err = strconv.Atoi(q.Get("offset"))
		if err != nil {
			writeJSON(w, 400, envelope{"error": envelope{"message": "时区偏移无效"}})
			return
		}
	}
	result, err := s.service.Timeline(r.Context(), claimsFromContext(r.Context()).Subject, q.Get("month"), q.Get("kind"), offset, page)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, 200, envelope{"data": result})
}
