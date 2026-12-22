package word

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strconv"

	"japanese-learning-app/internal/httputil"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/sm2"
)

// NoteDigestProvider is the optional interface for cross-module note enrichment.
type NoteDigestProvider interface {
	ListByReference(userID int64, refType string, refID int64, limit int) ([]NoteDigest, error)
}

// NoteDigest is a lightweight note reference for cross-module responses.
type NoteDigest struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
	Type  string `json:"type"`
}

// DailyGoalProvider returns the user's daily word review goal.
type DailyGoalProvider interface {
	GetWordDailyGoal(userID int64) int
}

// WordHandler handles HTTP requests for the word module.
type WordHandler struct {
	svc           *WordService
	noteSvc       NoteDigestProvider
	dailyGoal     DailyGoalProvider
	streak        user.StreakRecorder
	reviewCheckIn func(context.Context, int64) error
}

func (h *WordHandler) SetReviewCheckIn(checkIn func(context.Context, int64) error) {
	h.reviewCheckIn = checkIn
}

// NewWordHandler creates a WordHandler.
func NewWordHandler(svc *WordService) *WordHandler {
	return &WordHandler{svc: svc}
}

// NewWordHandlerWithNotes creates a WordHandler with optional note enrichment.
func NewWordHandlerWithNotes(svc *WordService, noteSvc NoteDigestProvider) *WordHandler {
	return &WordHandler{svc: svc, noteSvc: noteSvc}
}

// SetDailyGoalProvider sets an optional provider for the user's daily word goal.
func (h *WordHandler) SetDailyGoalProvider(p DailyGoalProvider) {
	h.dailyGoal = p
}

// SetStreakRecorder sets an optional recorder used to keep the study streak
// current after a rating. Nil disables check-ins.
func (h *WordHandler) SetStreakRecorder(r user.StreakRecorder) {
	h.streak = r
}

// RegisterRoutes registers routes onto the provided mux.
// Routes:
//
//	GET  /api/v1/words/search?q=...    → Search
//	GET  /api/v1/words/queue?level=N5   → GetReviewQueue
//	POST /api/v1/words/{id}/seen        → MarkSeen
//	POST /api/v1/words/{id}/rate        → SubmitRating
//	POST /api/v1/words/{id}/bookmark    → Bookmark
func (h *WordHandler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/words/search", h.handleSearch)
	mux.HandleFunc("GET /api/v1/words/{id}", h.handleGetWord)
	mux.HandleFunc("GET /api/v1/words/queue", h.handleGetReviewQueue)
	mux.HandleFunc("POST /api/v1/words/{id}/seen", h.handleMarkSeen)
	mux.HandleFunc("POST /api/v1/words/{id}/rate", h.handleSubmitRating)
	mux.HandleFunc("POST /api/v1/words/{id}/bookmark", h.handleBookmark)
}

// handleGetReviewQueue handles GET /api/v1/words/queue?level=N5&limit=50
func (h *WordHandler) handleGetReviewQueue(w http.ResponseWriter, r *http.Request) {
	userID, ok := user.UserIDFromContext(r.Context())
	if !ok {
		httputil.WriteError(w, http.StatusUnauthorized, "ERR_UNAUTHORIZED", "unauthorized", "")
		return
	}

	queue := r.URL.Query().Get("queue")
	if queue != "" && queue != "review" && queue != "new" {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_INVALID_QUEUE", "queue must be review or new", "")
		return
	}
	level := JLPTLevel(r.URL.Query().Get("level"))
	if level == "" {
		level = LevelN5
	}
	switch level {
	case LevelN5, LevelN4, LevelN3, LevelN2, LevelN1:
	case "all":
		if queue == "new" {
			httputil.WriteError(w, http.StatusBadRequest, "ERR_INVALID_LEVEL", "new words require a JLPT level", "")
			return
		}
		level = ""
	default:
		httputil.WriteError(w, http.StatusBadRequest, "ERR_INVALID_LEVEL", "invalid JLPT level", "")
		return
	}

	limit := parseLimitParam(r.URL.Query().Get("limit"), 0)
	if limit == 0 {
		limit = 50
		if h.dailyGoal != nil {
			if goal := h.dailyGoal.GetWordDailyGoal(userID); goal > 0 {
				limit = goal
			}
		}
	}

	var cards []WordCard
	var err error
	if queue == "new" {
		cards, err = h.svc.GetNewWordQueue(userID, level, limit)
	} else {
		cards, err = h.svc.GetReviewQueue(userID, level, limit)
	}
	if err != nil {
		slog.Error("handleGetReviewQueue failed", "err", err, "user_id", userID, "level", level, "limit", limit)
		httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "failed to load review queue", "")
		return
	}

	w.Header().Set("Cache-Control", "no-store")
	if r.URL.Query().Get("view") == "cards" {
		type card struct {
			Word  Word `json:"word"`
			IsNew bool `json:"is_new"`
		}
		items := make([]card, len(cards))
		for i, c := range cards {
			items[i] = card{Word: c.Word, IsNew: c.IsNew}
		}
		httputil.WriteLargeJSON(w, r, httputil.APIResponse{Data: items})
		return
	}
	// Enrich examples with furigana HTML for any that don't have it pre-rendered
	for i := range cards {
		examples := cards[i].Word.Examples
		for j := range examples {
			if examples[j].FuriganaHTML == "" && examples[j].Japanese != "" {
				examples[j].FuriganaHTML = FuriganaHTML(examples[j].Japanese)
			}
		}
	}

	httputil.WriteLargeJSON(w, r, httputil.APIResponse{Data: cards})
}

// handleMarkSeen handles POST /api/v1/words/{id}/seen.
// The learner has looked at the answer; persist a provisional record so the
// word will not be served again as a brand new card on the next page load.
func (h *WordHandler) handleMarkSeen(w http.ResponseWriter, r *http.Request) {
	userID, ok := user.UserIDFromContext(r.Context())
	if !ok {
		httputil.WriteError(w, http.StatusUnauthorized, "ERR_UNAUTHORIZED", "unauthorized", "")
		return
	}

	wordID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		slog.Error("handleMarkSeen: invalid word id", "err", err, "raw", r.PathValue("id"))
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid word id", "")
		return
	}

	if err := h.svc.MarkSeen(userID, wordID); err != nil {
		slog.Error("handleMarkSeen failed", "err", err, "user_id", userID, "word_id", wordID)
		httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "failed to mark word as seen", "")
		return
	}

	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: map[string]string{"status": "ok"}})
}

// handleSubmitRating handles POST /api/v1/words/{id}/rate
func (h *WordHandler) handleSubmitRating(w http.ResponseWriter, r *http.Request) {
	userID, ok := user.UserIDFromContext(r.Context())
	if !ok {
		httputil.WriteError(w, http.StatusUnauthorized, "ERR_UNAUTHORIZED", "unauthorized", "")
		return
	}

	wordID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid word id", "")
		return
	}

	var req struct {
		Rating    sm2.Rating `json:"rating"`
		RequestID string     `json:"request_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid request body", "")
		return
	}

	if err := h.svc.SubmitRatingOnce(userID, wordID, req.Rating, req.RequestID); err != nil {
		slog.Error("handleSubmitRating failed", "err", err, "user_id", userID, "word_id", wordID)
		httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "failed to save rating", "")
		return
	}

	user.RecordStudyDayBestEffort(h.streak, userID)
	if h.reviewCheckIn != nil {
		if err := h.reviewCheckIn(r.Context(), userID); err != nil {
			slog.Error("word review check-in failed", "err", err, "user_id", userID)
		}
	}

	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: map[string]string{"status": "ok"}})
}

// handleBookmark handles POST /api/v1/words/{id}/bookmark
func (h *WordHandler) handleBookmark(w http.ResponseWriter, r *http.Request) {
	userID, ok := user.UserIDFromContext(r.Context())
	if !ok {
		httputil.WriteError(w, http.StatusUnauthorized, "ERR_UNAUTHORIZED", "unauthorized", "")
		return
	}

	wordID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid word id", "")
		return
	}

	if err := h.svc.Bookmark(userID, wordID); err != nil {
		slog.Error("handleBookmark failed", "err", err, "user_id", userID, "word_id", wordID)
		httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "failed to update bookmark", "")
		return
	}

	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: map[string]string{"status": "ok"}})
}

// handleGetWord handles GET /api/v1/words/{id}
func (h *WordHandler) handleGetWord(w http.ResponseWriter, r *http.Request) {
	userID, ok := user.UserIDFromContext(r.Context())
	if !ok {
		httputil.WriteError(w, http.StatusUnauthorized, "ERR_UNAUTHORIZED", "unauthorized", "")
		return
	}

	wordID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid word id", "")
		return
	}

	wrd, err := h.svc.GetByID(wordID)
	if err != nil {
		slog.Error("handleGetWord failed", "err", err, "word_id", wordID)
		httputil.WriteError(w, http.StatusNotFound, "ERR_NOT_FOUND", "word not found", "")
		return
	}

	for index := range wrd.Examples {
		example := &wrd.Examples[index]
		if example.FuriganaHTML == "" && example.Japanese != "" {
			example.FuriganaHTML = FuriganaHTML(example.Japanese)
		}
	}

	type enriched struct {
		Word
		RelatedNotes []NoteDigest `json:"related_notes"`
	}
	response := enriched{Word: *wrd}

	if h.noteSvc != nil {
		notes, err := h.noteSvc.ListByReference(userID, "word", wordID, 5)
		if err == nil {
			response.RelatedNotes = notes
		}
	}

	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: response})
}

// parseLimitParam parses a limit query parameter, clamping to [1, 200] and
// returning fallback if the value is missing or invalid.
func parseLimitParam(raw string, fallback int) int {
	if raw == "" {
		return fallback
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 1 {
		return fallback
	}
	if n > 200 {
		return 200
	}
	return n
}
