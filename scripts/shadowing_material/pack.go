package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"

	"github.com/ikawaha/kagome-dict/ipa"
	"github.com/ikawaha/kagome/v2/tokenizer"

	"japanese-learning-app/internal/module/lesson"
)

func buildPack(ctx context.Context, directory string) (lessonPack, error) {
	var pack lessonPack
	if directory == "" {
		return pack, fmt.Errorf("--out is required")
	}
	var m manifest
	if err := readJSON(filepath.Join(directory, "manifest.json"), &m); err != nil {
		return pack, err
	}
	if strings.TrimSpace(m.Title) == "" || !validLevel(m.Level) || m.DurationMS <= 0 {
		return pack, fmt.Errorf("manifest is missing title, JLPT level or duration")
	}
	validHash := regexp.MustCompile(`^[a-f0-9]{64}$`)
	if !validHash.MatchString(m.VideoHash) || !validHash.MatchString(m.AudioHash) {
		return pack, fmt.Errorf("manifest has invalid media digests")
	}

	var src source
	if err := readJSON(filepath.Join(directory, "source.json"), &src); err != nil {
		return pack, err
	}
	if src.License == "" && src.Type == "user_supplied_file" {
		src.License = "local preview"
	}
	if src.PermissionNote == "" && src.Type == "user_supplied_file" {
		src.PermissionNote = "User-supplied file for local preview."
	}
	var cues []caption
	if err := readJSON(filepath.Join(directory, "captions.json"), &cues); err != nil {
		return pack, err
	}
	if err := validateTimeline(cues, m.DurationMS); err != nil {
		return pack, err
	}

	t, err := tokenizer.New(ipa.Dict(), tokenizer.OmitBosEos())
	if err != nil {
		return pack, fmt.Errorf("initialize Japanese tokenizer: %w", err)
	}
	sentences := make([]lesson.Sentence, 0, len(cues))
	var unknown, short, long []int
	for i, cue := range cues {
		if strings.TrimSpace(cue.Chinese) == "" {
			return pack, fmt.Errorf("cue %d is missing a Chinese translation in captions.json", i+1)
		}
		parts := cue.Tokens
		if len(parts) == 0 {
			parts = addReadings(t, cue.Japanese)
		}
		var written strings.Builder
		for _, part := range parts {
			written.WriteString(part.Surface)
			if part.Reading == "" && hasKanji(part.Surface) && (len(unknown) == 0 || unknown[len(unknown)-1] != i+1) {
				unknown = append(unknown, i+1)
			}
		}
		if written.String() != cue.Japanese {
			return pack, fmt.Errorf("cue %d tokens do not match its Japanese text; edit or remove tokens in captions.json", i+1)
		}
		switch length := cue.EndMS - cue.StartMS; {
		case length < 750:
			short = append(short, i+1)
		case length > 15000:
			long = append(long, i+1)
		}
		sentences = append(sentences, lesson.Sentence{Index: i, Tokens: parts, Chinese: cue.Chinese, StartMS: cue.StartMS, EndMS: cue.EndMS})
	}
	pack = lessonPack{
		Title: m.Title, Level: m.Level, Tags: []string{"视频跟读"}, Enabled: true, Version: 1,
		VideoURL:  "/shadowing-media/" + m.VideoHash[:16] + ".mp4",
		AudioURL:  "/audio/lessons/shadowing/" + m.AudioHash[:16] + ".wav",
		Config:    map[string]any{"media_type": "video", "media_duration_ms": m.DurationMS, "loop_count": 2, "source": src},
		Sentences: sentences,
	}
	pack.Config["media_url"] = pack.VideoURL
	pack.Config["video_url"] = pack.VideoURL
	pack.Config["audio_url"] = pack.AudioURL
	path := filepath.Join(directory, "lesson.json")
	stage, err := os.MkdirTemp(directory, ".validate-")
	if err != nil {
		return pack, fmt.Errorf("stage lesson validation: %w", err)
	}
	defer os.RemoveAll(stage)
	stagedPath := filepath.Join(stage, "lesson.json")
	if err := writeJSON(stagedPath, []lessonPack{pack}); err != nil {
		return pack, err
	}
	if err := command(ctx, "python3", "scripts/validate_lessons_shadowing.py", "--file", stagedPath); err != nil {
		return pack, err
	}
	if err := os.Rename(stagedPath, path); err != nil {
		return pack, fmt.Errorf("save validated lesson: %w", err)
	}
	report := map[string]any{"cue_count": len(cues), "media_duration_ms": m.DurationMS,
		"unannotated_kanji_cues": unknown, "short_cues": short, "long_cues": long}
	if err := writeJSON(filepath.Join(directory, "validation-report.json"), report); err != nil {
		return pack, err
	}
	if len(unknown) > 0 {
		fmt.Printf("Check kanji readings in cues %v. For manual readings add tokens to captions.json.\n", unknown)
	}
	fmt.Printf("Validated %d subtitles: %s\n", len(cues), path)
	return pack, nil
}

func addReadings(t *tokenizer.Tokenizer, text string) []lesson.FuriganaToken {
	var parts []lesson.FuriganaToken
	for _, word := range t.Tokenize(text) {
		part := lesson.FuriganaToken{Surface: word.Surface}
		if reading, ok := word.Reading(); ok && reading != "*" && hasKanji(word.Surface) {
			part.Reading = strings.Map(func(r rune) rune {
				if 'ァ' <= r && r <= 'ヶ' {
					return r - 0x60
				}
				return r
			}, reading)
		}
		parts = append(parts, part)
	}
	return parts
}

func hasKanji(text string) bool {
	return strings.ContainsFunc(text, func(r rune) bool { return unicode.Is(unicode.Han, r) })
}
