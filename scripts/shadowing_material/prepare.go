package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

func runPrepare(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("prepare", flag.ContinueOnError)
	video := fs.String("video", "", "input video file")
	out := fs.String("out", "", "new material pack directory")
	title := fs.String("title", "", "lesson title")
	level := fs.String("level", "N3", "JLPT level (N5–N1)")
	start := fs.Duration("start", 0, "optional in-point, e.g. 4m22s")
	limit := fs.Duration("duration", 0, "optional clip length, e.g. 41s")
	subtitles := fs.String("subtitles", "", "existing .srt, .vtt or caption .json, timed relative to the clip")
	model := fs.String("model", "", "local whisper.cpp model (required without --subtitles)")
	vad := fs.String("vad-model", "", "optional local whisper.cpp VAD model")
	ollama := fs.String("ollama-model", "", "optional installed Ollama model for draft Chinese translations")
	provenance := fs.String("source", "", "optional source JSON with attribution and permission")
	if err := parseFlags(fs, args); err != nil {
		return err
	}
	if *video == "" || *out == "" || strings.TrimSpace(*title) == "" {
		return fmt.Errorf("--video, --out and --title are required")
	}
	if !validLevel(*level) || *start < 0 || *limit < 0 {
		return fmt.Errorf("provide a valid JLPT level and nonnegative clip times")
	}
	if _, err := os.Stat(*out); err == nil || !os.IsNotExist(err) {
		return fmt.Errorf("cannot create %s: choose a new directory or resume with build/import", *out)
	}
	if *subtitles == "" && *model == "" {
		return fmt.Errorf("provide --subtitles or a local --model")
	}
	src := source{Type: "user_supplied_file", Name: filepath.Base(*video), SubtitleSource: "asr_draft"}
	if *subtitles != "" {
		src.SubtitleSource = "provided_subtitles"
	}
	if *provenance != "" {
		if err := readJSON(*provenance, &src); err != nil {
			return err
		}
	}
	inputHash, _, err := fileDigest(*video)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(*out), 0755); err != nil {
		return fmt.Errorf("create pack parent: %w", err)
	}
	stage, err := os.MkdirTemp(filepath.Dir(*out), ".shadowing-")
	if err != nil {
		return fmt.Errorf("create pack staging directory: %w", err)
	}
	defer os.RemoveAll(stage)

	fmt.Println("Preparing H.264/AAC video and 16 kHz reference audio…")
	if err := transcode(ctx, *video, stage, *start, *limit); err != nil {
		return err
	}
	videoPath, audioPath := filepath.Join(stage, "media.mp4"), filepath.Join(stage, "audio.wav")
	videoDuration, err := durationMS(ctx, videoPath)
	if err != nil {
		return err
	}
	audioDuration, err := durationMS(ctx, audioPath)
	if err != nil {
		return err
	}
	m := manifest{Title: strings.TrimSpace(*title), Level: *level, DurationMS: min(videoDuration, audioDuration), InputHash: inputHash}
	m.VideoHash, _, err = fileDigest(videoPath)
	if err != nil {
		return err
	}
	m.AudioHash, _, err = fileDigest(audioPath)
	if err != nil {
		return err
	}

	var cues []caption
	if *subtitles != "" {
		raw, readErr := os.ReadFile(*subtitles)
		if readErr != nil {
			return fmt.Errorf("read subtitles: %w", readErr)
		}
		cues, err = readSubtitles(strings.TrimPrefix(strings.ToLower(filepath.Ext(*subtitles)), "."), raw)
	} else {
		fmt.Println("Transcribing Japanese locally…")
		cues, err = transcribe(ctx, stage, *model, *vad, m.DurationMS)
	}
	if err != nil {
		return err
	}
	if err := validateTimeline(cues, m.DurationMS); err != nil {
		return err
	}
	if *ollama != "" {
		fmt.Println("Drafting Chinese translations with local Ollama…")
		if err := translateDraft(ctx, *ollama, cues); err != nil {
			return err
		}
	}
	if err := writeJSON(filepath.Join(stage, "manifest.json"), m); err != nil {
		return err
	}
	if err := writeJSON(filepath.Join(stage, "source.json"), src); err != nil {
		return err
	}
	if err := writeJSON(filepath.Join(stage, "captions.json"), cues); err != nil {
		return err
	}
	if err := os.Rename(stage, *out); err != nil {
		return fmt.Errorf("save new material pack: %w", err)
	}
	fmt.Printf("%s: %d cues, %d ms. Review captions.json and source.json before importing.\n", *out, len(cues), m.DurationMS)
	return nil
}

func transcode(ctx context.Context, video, stage string, start, limit time.Duration) error {
	args := []string{"-nostdin", "-hide_banner", "-loglevel", "error", "-ss", strconv.FormatFloat(start.Seconds(), 'f', 3, 64), "-i", video}
	if limit > 0 {
		args = append(args, "-t", strconv.FormatFloat(limit.Seconds(), 'f', 3, 64))
	}
	mp4 := filepath.Join(stage, "media.mp4")
	args = append(args, "-map", "0:v:0", "-map", "0:a:0")
	if start == 0 && limit == 0 && canRemux(ctx, video) {
		args = append(args, "-c", "copy")
	} else {
		args = append(args, "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p", "-c:a", "aac")
	}
	args = append(args, "-movflags", "+faststart", mp4)
	if err := command(ctx, "ffmpeg", args...); err != nil {
		return err
	}
	// Extract from the encoded clip so reference timing uses the very same audio.
	return command(ctx, "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-i", mp4, "-vn", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", filepath.Join(stage, "audio.wav"))
}

func canRemux(ctx context.Context, path string) bool {
	raw, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-show_entries", "stream=codec_name,codec_type,pix_fmt", "-of", "json", path).Output()
	if err != nil {
		return false
	}
	var media struct {
		Streams []struct {
			Codec  string `json:"codec_name"`
			Type   string `json:"codec_type"`
			Pixels string `json:"pix_fmt"`
		} `json:"streams"`
	}
	if err := json.Unmarshal(raw, &media); err != nil {
		return false
	}
	var video, audio bool
	var seenVideo, seenAudio bool
	for _, stream := range media.Streams {
		if stream.Type == "video" && !seenVideo {
			seenVideo, video = true, stream.Codec == "h264" && stream.Pixels == "yuv420p"
		}
		if stream.Type == "audio" && !seenAudio {
			seenAudio, audio = true, stream.Codec == "aac"
		}
	}
	return video && audio
}

func durationMS(ctx context.Context, path string) (int64, error) {
	raw, err := exec.CommandContext(ctx, "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path).Output()
	if err != nil {
		return 0, fmt.Errorf("probe %s: %w", path, err)
	}
	seconds, err := strconv.ParseFloat(strings.TrimSpace(string(raw)), 64)
	if err != nil || math.IsNaN(seconds) || math.IsInf(seconds, 0) || seconds < 0.001 {
		return 0, fmt.Errorf("invalid duration for %s: %q", path, raw)
	}
	return int64(math.Floor(seconds * 1000)), nil
}

func transcribe(ctx context.Context, stage, model, vad string, duration int64) ([]caption, error) {
	prefix := filepath.Join(stage, "transcript")
	args := []string{"-m", model, "-f", filepath.Join(stage, "audio.wav"), "-l", "ja", "-sow", "-ml", "160", "-oj", "-osrt", "-of", prefix}
	if vad != "" {
		args = append(args, "--vad", "-vm", vad, "-vsd", "330", "-vmsd", "28", "-vp", "100")
	}
	if err := command(ctx, "whisper-cli", args...); err != nil {
		return nil, err
	}
	var transcript struct {
		Cues []struct {
			Text    string                   `json:"text"`
			Offsets struct{ From, To int64 } `json:"offsets"`
		} `json:"transcription"`
	}
	if err := readJSON(prefix+".json", &transcript); err != nil {
		return nil, err
	}
	var cues []caption
	for _, item := range transcript.Cues {
		text := strings.TrimSpace(item.Text)
		if text == "" || item.Offsets.From >= duration {
			continue
		}
		start, end := max(0, item.Offsets.From), min(duration, item.Offsets.To)
		if len(cues) > 0 {
			previous := &cues[len(cues)-1]
			if (end-start < 850 && start <= previous.EndMS+250) || start <= previous.StartMS {
				previous.Japanese += text
				previous.EndMS = max(previous.EndMS, end)
				continue
			}
			if end > start {
				previous.EndMS = min(previous.EndMS, start)
			}
		}
		if end <= start {
			continue
		}
		cues = append(cues, caption{StartMS: start, EndMS: end, Japanese: text})
	}
	return cues, nil
}

func validLevel(level string) bool {
	return len(level) == 2 && level[0] == 'N' && level[1] >= '1' && level[1] <= '5'
}

// Ollama is opt-in. All requests go to the local instance in small batches.
func translateDraft(ctx context.Context, model string, cues []caption) error {
	var pending []int
	for i, cue := range cues {
		if strings.TrimSpace(cue.Chinese) == "" {
			pending = append(pending, i)
		}
	}
	for start := 0; start < len(pending); start += 12 {
		batch := pending[start:min(start+12, len(pending))]
		var input []string
		for _, i := range batch {
			input = append(input, cues[i].Japanese)
		}
		body, err := json.Marshal(input)
		if err != nil {
			return fmt.Errorf("encode translation input: %w", err)
		}
		lines, err := ollamaTranslate(ctx, model, body)
		if err != nil {
			return fmt.Errorf("translate cues %d–%d: %w", batch[0]+1, batch[len(batch)-1]+1, err)
		}
		if len(lines) != len(input) {
			return fmt.Errorf("Ollama returned %d translations for %d cues", len(lines), len(input))
		}
		for i, text := range lines {
			if strings.TrimSpace(text) == "" {
				return fmt.Errorf("Ollama returned empty translation for cue %d", batch[i]+1)
			}
			cues[batch[i]].Chinese = strings.TrimSpace(text)
		}
	}
	return nil
}
