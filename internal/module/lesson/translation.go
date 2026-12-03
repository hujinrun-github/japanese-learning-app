package lesson

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"japanese-learning-app/internal/httputil"
	"japanese-learning-app/internal/module/translation"
	"japanese-learning-app/internal/module/user"
)

type TranslationQuestion struct {
	Index     int
	Source    string
	Reference string
	Gradable  bool
}

type SentenceTranslationResult struct {
	Reference  string                            `json:"reference_translation"`
	Assessment translation.TranslationAssessment `json:"assessment"`
	Score      *int                              `json:"score"`
}

type TranslationSubmission struct {
	Index  int    `json:"sentence_index"`
	Source string `json:"source"`
	Answer string `json:"answer"`
	SentenceTranslationResult
}

type TranslationProgress struct {
	SentenceIndexes []int                   `json:"sentence_indexes"`
	Submissions     []TranslationSubmission `json:"submissions"`
}

type TranslationProgressStore interface {
	ListTranslationQuestions(context.Context, int64) ([]TranslationQuestion, error)
	GetTranslationProgress(context.Context, int64, int64) (TranslationProgress, error)
	SaveTranslationSubmissions(ctx context.Context, userID, lessonID int64, submissions []TranslationSubmission, importing bool) (int64, error)
}

type translationHandler struct {
	store           TranslationProgressStore
	acceptedAnswers map[translationPrompt][]string
}

func RegisterTranslationRoutes(mux *http.ServeMux, store TranslationProgressStore) error {
	accepted, err := loadAcceptedTranslations()
	if err != nil {
		return err
	}
	h := translationHandler{store: store, acceptedAnswers: accepted}
	mux.HandleFunc("GET /api/v1/lessons/{id}/translation-progress", h.progress)
	mux.HandleFunc("POST /api/v1/lessons/{id}/translation-progress/import", h.importProgress)
	mux.HandleFunc("POST /api/v1/lessons/{id}/sentences/{index}/translation", h.grade)
	return nil
}

func translationRequestIDs(w http.ResponseWriter, r *http.Request) (userID, lessonID int64, ok bool) {
	userID, authenticated := user.UserIDFromContext(r.Context())
	if !authenticated || userID <= 0 {
		httputil.WriteError(w, http.StatusUnauthorized, "ERR_UNAUTHORIZED", "unauthorized", "")
		return 0, 0, false
	}
	lessonID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || lessonID <= 0 {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid lesson id", "")
		return 0, 0, false
	}
	return userID, lessonID, true
}

func decodeTranslationRequest(w http.ResponseWriter, r *http.Request, maxBytes int64, dest any) bool {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBytes))
	if err := decoder.Decode(dest); err != nil || decoder.Decode(new(json.RawMessage)) != io.EOF {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid translation submission", "")
		return false
	}
	return true
}

func writeTranslationError(w http.ResponseWriter, r *http.Request, lessonID int64, err error) {
	slog.ErrorContext(r.Context(), "lesson translation request failed", "lesson_id", lessonID, "err", err)
	httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "could not load or save translation progress", "")
}

func (h translationHandler) assessLessonTranslation(q TranslationQuestion, answer string) SentenceTranslationResult {
	assessment := translation.TranslationAssessment{Result: translation.AssessmentNoReference}
	if q.Gradable {
		prompt := translationPrompt{Source: q.Source, Reference: q.Reference}
		assessment = translation.AssessTranslation(string(translation.DirectionJP2CN), q.Source, q.Reference, answer, h.acceptedAnswers[prompt]...)
	}
	result := SentenceTranslationResult{Reference: q.Reference, Assessment: assessment}
	switch assessment.Result {
	case translation.AssessmentReferenceMatch, translation.AssessmentEquivalent:
		score := 100
		result.Score = &score
	case translation.AssessmentMeaningChanged:
		score := 0
		result.Score = &score
	}
	return result
}

func (h translationHandler) progress(w http.ResponseWriter, r *http.Request) {
	userID, lessonID, ok := translationRequestIDs(w, r)
	if !ok {
		return
	}
	progress, err := h.store.GetTranslationProgress(r.Context(), userID, lessonID)
	if err != nil {
		writeTranslationError(w, r, lessonID, err)
		return
	}
	// The store returns submissions that still match the current lesson content.
	// Reassess for display so older results benefit from corrected rules without
	// writing an old answer over a concurrent submission from another device.
	for i := range progress.Submissions {
		submission := &progress.Submissions[i]
		question := TranslationQuestion{Source: submission.Source, Reference: submission.Reference, Gradable: true}
		submission.SentenceTranslationResult = h.assessLessonTranslation(question, submission.Answer)
	}
	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: progress})
}

func (h translationHandler) grade(w http.ResponseWriter, r *http.Request) {
	userID, lessonID, ok := translationRequestIDs(w, r)
	if !ok {
		return
	}
	index, err := strconv.Atoi(r.PathValue("index"))
	if err != nil || index < 0 {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid sentence index", "")
		return
	}
	var input struct {
		Answer string `json:"user_translation"`
	}
	if !decodeTranslationRequest(w, r, 32<<10, &input) {
		return
	}
	answer := strings.TrimSpace(input.Answer)
	if answer == "" || utf8.RuneCountInString(answer) > 2000 {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "translation must contain 1 to 2000 characters", "")
		return
	}
	ctx := r.Context()
	questions, err := h.store.ListTranslationQuestions(ctx, lessonID)
	if err != nil {
		writeTranslationError(w, r, lessonID, err)
		return
	}
	for _, question := range questions {
		if question.Index != index || strings.TrimSpace(question.Source) == "" {
			continue
		}
		result := h.assessLessonTranslation(question, answer)
		if result.Assessment.Result != translation.AssessmentNoReference {
			submission := TranslationSubmission{Index: index, Source: question.Source, Answer: answer, SentenceTranslationResult: result}
			count, err := h.store.SaveTranslationSubmissions(ctx, userID, lessonID, []TranslationSubmission{submission}, false)
			if err != nil {
				writeTranslationError(w, r, lessonID, err)
				return
			}
			if count == 0 {
				httputil.WriteError(w, http.StatusConflict, "ERR_LESSON_CONTENT_CHANGED", "lesson content changed", "")
				return
			}
		}
		httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: result})
		return
	}
	httputil.WriteError(w, http.StatusNotFound, "ERR_NOT_FOUND", "lesson sentence not found", "")
}

func (h translationHandler) importProgress(w http.ResponseWriter, r *http.Request) {
	userID, lessonID, ok := translationRequestIDs(w, r)
	if !ok {
		return
	}
	var input struct {
		Submissions []struct {
			Index     int    `json:"sentence_index"`
			Source    string `json:"source"`
			Reference string `json:"reference_translation"`
			Answer    string `json:"answer"`
		} `json:"submissions"`
	}
	if !decodeTranslationRequest(w, r, 4<<20, &input) {
		return
	}
	if len(input.Submissions) > 100 {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "too many translation submissions", "")
		return
	}
	ctx := r.Context()
	questions, err := h.store.ListTranslationQuestions(ctx, lessonID)
	if err != nil {
		writeTranslationError(w, r, lessonID, err)
		return
	}
	byIndex := make(map[int]TranslationQuestion, len(questions))
	for _, question := range questions {
		byIndex[question.Index] = question
	}
	submissions := make([]TranslationSubmission, 0, len(input.Submissions))
	for _, item := range input.Submissions {
		question, found := byIndex[item.Index]
		answer := strings.TrimSpace(item.Answer)
		if !found || !question.Gradable || question.Source != item.Source || question.Reference != item.Reference ||
			answer == "" || utf8.RuneCountInString(answer) > 2000 {
			continue
		}
		delete(byIndex, item.Index)
		result := h.assessLessonTranslation(question, answer)
		if result.Assessment.Result != translation.AssessmentNoReference {
			submissions = append(submissions, TranslationSubmission{Index: item.Index, Source: question.Source, Answer: answer, SentenceTranslationResult: result})
		}
	}
	if _, err := h.store.SaveTranslationSubmissions(ctx, userID, lessonID, submissions, true); err != nil {
		writeTranslationError(w, r, lessonID, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
