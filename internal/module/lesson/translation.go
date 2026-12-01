package lesson

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"japanese-learning-app/internal/httputil"
	"japanese-learning-app/internal/module/translation"
)

type sentenceTranslationResult struct {
	Reference  string                            `json:"reference_translation"`
	Assessment translation.TranslationAssessment `json:"assessment"`
	Score      *int                              `json:"score"`
}

func (s *LessonService) gradeTranslation(lessonID int64, index int, answer string) (sentenceTranslationResult, error) {
	sentences, err := s.GetSentences(lessonID)
	if err != nil {
		return sentenceTranslationResult{}, fmt.Errorf("load sentences for translation: %w", err)
	}
	for _, sentence := range sentences {
		if sentence.Index != index {
			continue
		}
		var source strings.Builder
		for _, token := range sentence.Tokens {
			source.WriteString(token.Surface)
		}
		if strings.TrimSpace(source.String()) == "" {
			break
		}
		reference := strings.TrimSpace(sentence.Chinese)
		assessment := translation.AssessTranslation(string(translation.DirectionJP2CN), source.String(), reference, answer)
		result := sentenceTranslationResult{Reference: reference, Assessment: assessment}
		switch assessment.Result {
		case translation.AssessmentReferenceMatch, translation.AssessmentEquivalent:
			score := 100
			result.Score = &score
		case translation.AssessmentMeaningChanged:
			score := 0
			result.Score = &score
		}
		return result, nil
	}
	return sentenceTranslationResult{}, fmt.Errorf("find lesson sentence %d: %w", index, sql.ErrNoRows)
}

func (h *LessonHandler) handleGradeTranslation(w http.ResponseWriter, r *http.Request) {
	id, idErr := strconv.ParseInt(r.PathValue("id"), 10, 64)
	index, indexErr := strconv.Atoi(r.PathValue("index"))
	if idErr != nil || indexErr != nil || id <= 0 || index < 0 {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid lesson or sentence index", "")
		return
	}

	var input struct {
		Answer string `json:"user_translation"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10))
	if err := decoder.Decode(&input); err != nil || decoder.Decode(new(json.RawMessage)) != io.EOF {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid translation submission", "")
		return
	}
	answer := strings.TrimSpace(input.Answer)
	if answer == "" || utf8.RuneCountInString(answer) > 2000 {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "translation must contain 1 to 2000 characters", "")
		return
	}

	result, err := h.svc.gradeTranslation(id, index, answer)
	if errors.Is(err, sql.ErrNoRows) {
		httputil.WriteError(w, http.StatusNotFound, "ERR_NOT_FOUND", "lesson sentence not found", "")
		return
	}
	if err != nil {
		slog.ErrorContext(r.Context(), "grade lesson sentence translation", "lesson_id", id, "index", index, "err", err)
		httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "failed to grade translation", "")
		return
	}
	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: result})
}
