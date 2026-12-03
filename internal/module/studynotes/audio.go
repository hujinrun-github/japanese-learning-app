package studynotes

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

type AudioWorker struct {
	Root   string
	Python string
	Script string
}

func (a AudioWorker) Generate(ctx context.Context, s *Store) error {
	pending, err := s.PendingAudio(ctx, a.Root, 30)
	if err != nil || len(pending) == 0 {
		return err
	}
	payload, err := json.Marshal(pending)
	if err != nil {
		return fmt.Errorf("encode Japanese study audio batch: %w", err)
	}
	job, cancel := context.WithTimeout(ctx, 4*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(job, a.Python, a.Script, "--audio-root", a.Root)
	cmd.Stdin = bytes.NewReader(payload)
	var diagnostics bytes.Buffer
	cmd.Stderr = &diagnostics
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("generate Japanese study audio: %w: %s", err, strings.TrimSpace(diagnostics.String()))
	}
	return nil
}

func (s *Store) PendingAudio(ctx context.Context, root string, limit int) ([]string, error) {
	sentences, err := s.ExampleSentences(ctx)
	if err != nil {
		return nil, err
	}
	pending := []string{}
	for _, sentence := range sentences {
		url, err := s.AudioURL(ctx, root, sentence)
		if err != nil {
			return nil, err
		}
		if url == "" {
			pending = append(pending, sentence)
			if limit > 0 && len(pending) == limit {
				break
			}
		}
	}
	return pending, nil
}
