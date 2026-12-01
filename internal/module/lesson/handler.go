package lesson

import (
	"database/sql"
	"errors"
	"log/slog"
	"net/http"
	"strconv"

	"japanese-learning-app/internal/httputil"
)

// LessonHandler handles HTTP requests for the lesson module.
type LessonHandler struct {
	svc *LessonService
}

// NewLessonHandler creates a LessonHandler.
func NewLessonHandler(svc *LessonService) *LessonHandler {
	return &LessonHandler{svc: svc}
}

// RegisterRoutes registers lesson routes onto the provided mux.
// Routes:
//
//	GET  /api/v1/lessons?level=N5         → ListSummaries
//	GET  /api/v1/lessons/{id}             → GetDetail
//	GET  /api/v1/lessons/{id}/sentences   → GetSentences
//	POST /api/v1/lessons/{id}/sentences/{index}/translation → GradeTranslation
func (h *LessonHandler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/lessons", h.handleListSummaries)
	mux.HandleFunc("GET /api/v1/lessons/{id}", h.handleGetDetail)
	mux.HandleFunc("GET /api/v1/lessons/{id}/sentences", h.handleGetSentences)
	mux.HandleFunc("POST /api/v1/lessons/{id}/sentences/{index}/translation", h.handleGradeTranslation)
}

func (h *LessonHandler) handleListSummaries(w http.ResponseWriter, r *http.Request) {
	level := JLPTLevel(r.URL.Query().Get("level"))
	if level == "" {
		level = LevelN5
	}

	summaries, err := h.svc.ListSummaries(level)
	if err != nil {
		slog.Error("handleListSummaries failed", "err", err)
		httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "failed to list lessons", "")
		return
	}

	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: summaries})
}

func (h *LessonHandler) handleGetDetail(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid id", "")
		return
	}

	l, err := h.svc.GetDetail(id)
	if err != nil {
		slog.Error("handleGetDetail failed", "err", err, "lesson_id", id)
		if errors.Is(err, sql.ErrNoRows) {
			httputil.WriteError(w, http.StatusNotFound, "ERR_NOT_FOUND", "lesson not found", "")
		} else {
			httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "failed to load lesson", "")
		}
		return
	}

	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: l})
}

func (h *LessonHandler) handleGetSentences(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid id", "")
		return
	}

	sentences, err := h.svc.GetSentences(id)
	if err != nil {
		slog.Error("handleGetSentences failed", "err", err, "lesson_id", id)
		httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "failed to load lesson sentences", "")
		return
	}

	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: sentences})
}
