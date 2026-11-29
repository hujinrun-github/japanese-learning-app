// shadowing_material prepares and imports one reviewed video shadowing lesson.
package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"japanese-learning-app/internal/module/lesson"
)

type caption struct {
	StartMS  int64                  `json:"start_ms"`
	EndMS    int64                  `json:"end_ms"`
	Japanese string                 `json:"japanese"`
	Chinese  string                 `json:"chinese"`
	Tokens   []lesson.FuriganaToken `json:"tokens,omitempty"`
}

type manifest struct {
	Title      string `json:"title"`
	Level      string `json:"jlpt_level"`
	DurationMS int64  `json:"media_duration_ms"`
	InputHash  string `json:"input_sha256"`
	VideoHash  string `json:"video_sha256"`
	AudioHash  string `json:"audio_sha256"`
}

type source struct {
	Type           string `json:"source_type"`
	Name           string `json:"source_name"`
	URL            string `json:"source_url,omitempty"`
	License        string `json:"license"`
	PermissionNote string `json:"permission_note"`
	SubtitleSource string `json:"subtitle_source"`
}

type lessonPack struct {
	Title     string            `json:"title"`
	Level     string            `json:"jlpt_level"`
	Tags      []string          `json:"tags"`
	AudioURL  string            `json:"audio_url"`
	VideoURL  string            `json:"video_url"`
	Enabled   bool              `json:"shadowing_enabled"`
	Version   int               `json:"shadowing_version"`
	Config    map[string]any    `json:"shadowing_config"`
	Sentences []lesson.Sentence `json:"sentences"`
}

func main() {
	log.SetFlags(0)
	if err := run(context.Background(), os.Args[1:]); err != nil && !errors.Is(err, flag.ErrHelp) {
		log.Printf("shadowing material: %v", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	if len(args) == 0 || args[0] == "--help" || args[0] == "-h" {
		fmt.Fprintln(os.Stderr, "Usage: go run ./scripts/shadowing_material <prepare|build|import> [flags]")
		return nil
	}
	switch args[0] {
	case "prepare":
		return runPrepare(ctx, args[1:])
	case "build":
		fs := flag.NewFlagSet("build", flag.ContinueOnError)
		out := fs.String("out", "", "material pack directory")
		if err := parseFlags(fs, args[1:]); err != nil {
			return err
		}
		_, err := buildPack(ctx, *out)
		return err
	case "import":
		return runImport(ctx, args[1:])
	default:
		return fmt.Errorf("unknown command %q", args[0])
	}
}

func parseFlags(fs *flag.FlagSet, args []string) error {
	if err := fs.Parse(args); err != nil {
		return err
	}
	if fs.NArg() != 0 {
		return fmt.Errorf("unexpected positional arguments: %v", fs.Args())
	}
	return nil
}

func readJSON(path string, target any) error {
	data, err := os.ReadFile(path)
	if err != nil {
		return fmt.Errorf("read %s: %w", path, err)
	}
	if err := json.Unmarshal(data, target); err != nil {
		return fmt.Errorf("parse %s: %w", path, err)
	}
	return nil
}

func writeJSON(path string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("encode %s: %w", path, err)
	}
	return writeFile(path, strings.NewReader(string(data)+"\n"))
}

func writeFile(path string, contents io.Reader) error {
	file, err := os.CreateTemp(filepath.Dir(path), ".shadowing-*")
	if err != nil {
		return fmt.Errorf("create temporary file for %s: %w", path, err)
	}
	defer os.Remove(file.Name())
	_, copyErr := io.Copy(file, contents)
	if err := errors.Join(copyErr, file.Close()); err != nil {
		return fmt.Errorf("write %s: %w", path, err)
	}
	if err := os.Rename(file.Name(), path); err != nil {
		return fmt.Errorf("save %s: %w", path, err)
	}
	return nil
}

func fileDigest(path string) (string, int64, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", 0, fmt.Errorf("open %s: %w", path, err)
	}
	defer file.Close()
	hash := sha256.New()
	n, err := io.Copy(hash, file)
	if err != nil {
		return "", 0, fmt.Errorf("hash %s: %w", path, err)
	}
	return fmt.Sprintf("%x", hash.Sum(nil)), n, nil
}

func command(ctx context.Context, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("run %s: %w", name, err)
	}
	return nil
}
