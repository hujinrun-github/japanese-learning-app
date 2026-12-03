package studynotes

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"

	"japanese-learning-app/internal/httputil"
	"japanese-learning-app/internal/module/word"
)

type ExampleDetail struct {
	Japanese     string               `json:"japanese"`
	Translations []string             `json:"translations"`
	Furigana     []word.FuriganaToken `json:"furigana,omitempty"`
	AudioURL     string               `json:"audio_url,omitempty"`
}

type Detail struct {
	Traits       []string           `json:"traits,omitempty"`
	Aliases      []string           `json:"aliases,omitempty"`
	Sections     []Section          `json:"sections,omitempty"`
	Examples     []ExampleDetail    `json:"examples,omitempty"`
	Translations map[int64][]string `json:"translations,omitempty"`
	Related      []RelatedWord      `json:"related,omitempty"`
}

type RelatedWord struct {
	ID      int64  `json:"id"`
	Title   string `json:"title"`
	Reading string `json:"reading"`
	Example string `json:"example"`
}

func (s *Store) Detail(ctx context.Context, kind string, id int64, audioDir string) (Detail, error) {
	var result Detail
	parent, table := "word_id", "word_examples"
	if kind == "grammar" {
		parent, table = "grammar_point_id", "grammar_examples"
	}
	rows, err := s.db.QueryContext(ctx, `SELECT document FROM japanese_study_notes WHERE `+parent+`=$1 AND archived_at IS NULL ORDER BY source_path`, id)
	if err != nil {
		return result, fmt.Errorf("load Japanese study detail: %w", err)
	}
	var documents []Document
	for rows.Next() {
		var raw []byte
		var doc Document
		if err := rows.Scan(&raw); err != nil {
			rows.Close()
			return result, fmt.Errorf("scan Japanese study detail: %w", err)
		}
		if err := json.Unmarshal(raw, &doc); err != nil {
			rows.Close()
			return result, fmt.Errorf("decode Japanese study detail: %w", err)
		}
		documents = append(documents, doc)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return result, fmt.Errorf("read Japanese study detail: %w", err)
	}
	if len(documents) == 0 {
		return result, nil
	}
	type original struct {
		id          int64
		translation string
	}
	base := map[string]original{}
	rows, err = s.db.QueryContext(ctx, `SELECT id,japanese,chinese FROM `+table+` WHERE `+parent+`=$1 ORDER BY position`, id)
	if err != nil {
		return result, fmt.Errorf("load original examples: %w", err)
	}
	for rows.Next() {
		var item original
		var japanese string
		if err := rows.Scan(&item.id, &japanese, &item.translation); err != nil {
			rows.Close()
			return result, fmt.Errorf("scan original example: %w", err)
		}
		if key := ExampleKey(japanese); base[key].id == 0 {
			base[key] = item
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return result, fmt.Errorf("read original examples: %w", err)
	}

	knownSection, knownAlias := map[string]bool{}, map[string]bool{}
	examplePositions := map[string]int{}
	result.Translations = map[int64][]string{}
	for _, doc := range documents {
		for _, trait := range doc.Traits {
			if !slices.Contains(result.Traits, trait) {
				result.Traits = append(result.Traits, trait)
			}
		}
		for _, alias := range doc.Aliases {
			if key := Fold(alias); key != "" && !knownAlias[key] {
				result.Aliases = append(result.Aliases, alias)
				knownAlias[key] = true
			}
		}
		for _, section := range doc.Sections {
			payload, err := json.Marshal(section)
			if err != nil {
				return result, fmt.Errorf("encode Japanese content section: %w", err)
			}
			key := Fold(string(payload))
			if !knownSection[key] {
				knownSection[key] = true
				result.Sections = append(result.Sections, section)
			}
		}
		for _, example := range doc.Examples {
			key := ExampleKey(example.Japanese)
			if previous, ok := base[key]; ok {
				if translationKey(previous.translation) != translationKey(example.Chinese) {
					result.Translations[previous.id] = addTranslation(result.Translations[previous.id], example.Chinese)
				}
				continue
			}
			if index, ok := examplePositions[key]; ok {
				item := &result.Examples[index]
				item.Translations = addTranslation(item.Translations, example.Chinese)
				continue
			}
			audio, err := s.AudioURL(ctx, audioDir, example.Japanese)
			if err != nil {
				return result, err
			}
			examplePositions[key] = len(result.Examples)
			result.Examples = append(result.Examples, ExampleDetail{
				Japanese: example.Japanese, Translations: []string{example.Chinese},
				Furigana: word.FuriganaTokens(example.Japanese), AudioURL: audio,
			})
		}
	}
	if kind == "word" {
		result.Related, err = s.relatedWords(ctx, id)
		if err != nil {
			return result, err
		}
	}
	return result, nil
}

func translationKey(text string) string {
	return strings.TrimRight(Fold(text), "。")
}

func addTranslation(values []string, value string) []string {
	for _, existing := range values {
		if translationKey(existing) == translationKey(value) {
			return values
		}
	}
	return append(values, value)
}

func ExampleAudioKey(sentence string) string { return "examples/" + digest(sentence)[:16] + ".wav" }

func (s *Store) AudioURL(ctx context.Context, audioDir, sentence string) (string, error) {
	key := ExampleAudioKey(sentence)
	if audioDir != "" {
		file, err := os.OpenInRoot(audioDir, key)
		if err == nil {
			info, statErr := file.Stat()
			file.Close()
			if statErr != nil {
				return "", fmt.Errorf("stat study audio: %w", statErr)
			}
			if info.Mode().IsRegular() && info.Size() > 44 {
				return "/audio/" + key, nil
			}
		} else if !errors.Is(err, fs.ErrNotExist) {
			return "", fmt.Errorf("read study audio: %w", err)
		}
	}
	var exists bool
	if err := s.db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM audio_objects WHERE object_key=$1 AND deleted_at IS NULL AND visibility='public')`, key).Scan(&exists); err != nil {
		return "", fmt.Errorf("look up study audio: %w", err)
	}
	if exists {
		return "/audio/" + key, nil
	}
	return "", nil
}

func (s *Store) relatedWords(ctx context.Context, id int64) ([]RelatedWord, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT w.id,w.kanji_form,w.reading,p.example
		FROM japanese_study_verb_pairs p JOIN words w
		ON w.id=CASE WHEN p.intransitive_id=$1 THEN p.transitive_id ELSE p.intransitive_id END
		WHERE p.intransitive_id=$1 OR p.transitive_id=$1 ORDER BY w.id`, id)
	if err != nil {
		return nil, fmt.Errorf("load Japanese study related words: %w", err)
	}
	defer rows.Close()
	var result []RelatedWord
	for rows.Next() {
		var related RelatedWord
		if err := rows.Scan(&related.ID, &related.Title, &related.Reading, &related.Example); err != nil {
			return nil, fmt.Errorf("scan Japanese study related word: %w", err)
		}
		result = append(result, related)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read Japanese study related words: %w", err)
	}
	return result, nil
}

func RegisterRoutes(mux *http.ServeMux, store *Store, audioDir string) {
	mux.HandleFunc("GET /api/v1/japanese-study/{kind}/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		kind := r.PathValue("kind")
		if err != nil || id <= 0 || (kind != "word" && kind != "grammar") {
			httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid entry", "")
			return
		}
		detail, err := store.Detail(r.Context(), kind, id, audioDir)
		if err != nil {
			slog.Error("load Japanese study supplement", "kind", kind, "id", id, "err", err)
			httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "study content is temporarily unavailable", "")
			return
		}
		httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: detail})
	})
	mux.HandleFunc("GET /api/v1/japanese-study/status", func(w http.ResponseWriter, r *http.Request) {
		at, report, err := store.LastSync(r.Context())
		if errors.Is(err, sql.ErrNoRows) {
			httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: map[string]any{"synced_at": nil}})
			return
		}
		if err != nil {
			slog.Error("read Japanese study sync status", "err", err)
			httputil.WriteError(w, http.StatusInternalServerError, "ERR_INTERNAL", "sync status is temporarily unavailable", "")
			return
		}
		// Source paths are operational diagnostics, not learner content.
		httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: map[string]any{
			"synced_at": at, "scanned": report.Scanned, "added": report.Added, "updated": report.Updated,
			"archived": report.Archived, "needs_review": len(report.Review),
		}})
	})
}

func (s *Store) ExampleSentences(ctx context.Context) ([]string, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT sentence FROM (
		SELECT e->>'japanese' AS sentence FROM japanese_study_notes n
		CROSS JOIN LATERAL jsonb_array_elements(n.document->'examples') e WHERE n.archived_at IS NULL
		UNION SELECT e.japanese FROM word_examples e WHERE EXISTS(
			SELECT 1 FROM japanese_study_notes n WHERE n.word_id=e.word_id AND n.archived_at IS NULL)
		UNION SELECT e.japanese FROM grammar_examples e WHERE EXISTS(
			SELECT 1 FROM japanese_study_notes n WHERE n.grammar_point_id=e.grammar_point_id AND n.archived_at IS NULL)
		) examples ORDER BY sentence`)
	if err != nil {
		return nil, fmt.Errorf("load pending Japanese study sentences: %w", err)
	}
	defer rows.Close()
	var result []string
	for rows.Next() {
		var sentence string
		if err := rows.Scan(&sentence); err != nil {
			return nil, fmt.Errorf("scan Japanese study sentence: %w", err)
		}
		if strings.TrimSpace(sentence) != "" {
			result = append(result, sentence)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read Japanese study sentences: %w", err)
	}
	return result, nil
}
