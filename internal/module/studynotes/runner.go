package studynotes

import (
	"context"
	"fmt"
	"log/slog"
	"time"
)

func (s *Store) Run(ctx context.Context, root string, interval time.Duration, audio *AudioWorker) {
	timer := time.NewTicker(interval)
	defer timer.Stop()
	for {
		report, err := s.SyncVault(ctx, root, false)
		if err != nil {
			slog.ErrorContext(ctx, "Japanese study sync failed", "err", err)
		} else {
			slog.InfoContext(ctx, "Japanese study sync completed", "scanned", report.Scanned, "added", report.Added, "updated", report.Updated, "archived", report.Archived, "review", len(report.Review))
			if audio != nil {
				if err := audio.Generate(ctx, s); err != nil {
					slog.ErrorContext(ctx, "Japanese study audio batch failed", "err", err)
				}
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
	}
}

func ParseInterval(raw string) (time.Duration, error) {
	if raw == "" {
		return 5 * time.Minute, nil
	}
	interval, err := time.ParseDuration(raw)
	if err != nil || interval <= 0 {
		return 0, fmt.Errorf("JAPANESE_VAULT_SYNC_INTERVAL must be a positive duration")
	}
	return interval, nil
}
