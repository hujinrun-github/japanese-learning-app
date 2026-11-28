package admin

import (
	"bufio"
	"fmt"
	"html"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

const maxShadowingSentences = 500

type shadowingVideoSentence struct {
	Japanese string `json:"japanese"`
	Chinese  string `json:"chinese"`
	StartMS  int64  `json:"start_ms"`
	EndMS    int64  `json:"end_ms"`
}

func parseShadowingSubtitles(input string) ([]shadowingVideoSentence, error) {
	if !utf8.ValidString(input) {
		return nil, fmt.Errorf("subtitles must be UTF-8")
	}
	input = strings.TrimPrefix(input, "\uFEFF")
	scanner := bufio.NewScanner(strings.NewReader(input))
	tag := regexp.MustCompile(`<[^>]*>`)
	var sentences []shadowingVideoSentence
	var lines []string
	addCue := func() error {
		if len(lines) == 0 {
			return nil
		}
		cue := lines
		lines = nil
		if cue[0] == "WEBVTT" || strings.HasPrefix(cue[0], "WEBVTT ") ||
			cue[0] == "NOTE" || strings.HasPrefix(cue[0], "NOTE ") ||
			cue[0] == "STYLE" || cue[0] == "REGION" {
			return nil
		}
		if !strings.Contains(cue[0], "-->") {
			cue = cue[1:]
		}
		if len(cue) < 2 || len(sentences) == maxShadowingSentences {
			return fmt.Errorf("invalid subtitle cue or more than %d cues", maxShadowingSentences)
		}
		start, end, ok := strings.Cut(cue[0], "-->")
		endFields := strings.Fields(end)
		if !ok || len(endFields) == 0 {
			return fmt.Errorf("invalid timestamps for subtitle %d", len(sentences)+1)
		}
		startMS, startOK := subtitleTimeMS(strings.TrimSpace(start))
		endMS, endOK := subtitleTimeMS(endFields[0])
		if !startOK || !endOK || endMS <= startMS ||
			(len(sentences) > 0 && startMS < sentences[len(sentences)-1].EndMS) {
			return fmt.Errorf("invalid or overlapping timestamps for subtitle %d", len(sentences)+1)
		}
		japanese := strings.TrimSpace(html.UnescapeString(tag.ReplaceAllString(strings.Join(cue[1:], " "), "")))
		if japanese == "" {
			return fmt.Errorf("subtitle %d has no text", len(sentences)+1)
		}
		sentences = append(sentences, shadowingVideoSentence{Japanese: japanese, StartMS: startMS, EndMS: endMS})
		return nil
	}
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line != "" {
			lines = append(lines, line)
			continue
		}
		if err := addCue(); err != nil {
			return nil, err
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, fmt.Errorf("read subtitle cues: %w", err)
	}
	if err := addCue(); err != nil {
		return nil, err
	}
	if len(sentences) == 0 {
		return nil, fmt.Errorf("no timed Japanese speech found")
	}
	return sentences, nil
}

func subtitleTimeMS(value string) (int64, bool) {
	value = strings.Replace(value, ",", ".", 1)
	clock, fraction, ok := strings.Cut(value, ".")
	ms, err := strconv.ParseUint(fraction, 10, 16)
	parts := strings.Split(clock, ":")
	if !ok || err != nil || len(fraction) != 3 || (len(parts) != 2 && len(parts) != 3) {
		return 0, false
	}
	var seconds uint64
	for _, part := range parts {
		number, err := strconv.ParseUint(part, 10, 8)
		if err != nil || len(part) != 2 || number >= 60 {
			return 0, false
		}
		seconds = 60*seconds + number
	}
	return int64(seconds*1000 + ms), true
}
