package cli

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"time"

	pgdata "japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/module/studynotes"
	"japanese-learning-app/internal/store"
)

func runSyncJapaneseStudy(args []string) int {
	flags := flag.NewFlagSet("sync-japanese-study", flag.ContinueOnError)
	vault := flags.String("vault", os.Getenv("JAPANESE_VAULT_PATH"), "Japanese Obsidian vault path")
	database := flags.String("database-url", os.Getenv("DATABASE_URL"), "PostgreSQL database URL")
	apply := flags.Bool("apply", false, "write the matched supplements and record the sync")
	audioPlan := flags.Bool("audio-plan", false, "list active example text that needs matching audio")
	audioRoot := flags.String("audio-root", os.Getenv("AUDIO_STORE_PATH"), "local examples audio storage")
	if err := flags.Parse(args); err != nil {
		return 2
	}
	if *database == "" || (!*audioPlan && *vault == "") {
		fmt.Fprintln(os.Stderr, "DATABASE_URL and a Japanese vault path are required (the audio plan only needs DATABASE_URL)")
		return 2
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	adapter := pgdata.Adapter{}
	db, err := adapter.Open(ctx, store.DatabaseConfig{DatabaseURL: *database, MaxOpenConns: 2})
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	defer db.Close()
	repository := studynotes.NewStore(db)
	if *audioPlan {
		pending, err := repository.PendingAudio(ctx, *audioRoot, 0)
		if err == nil {
			err = json.NewEncoder(os.Stdout).Encode(pending)
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
		return 0
	}
	if *apply {
		if err := adapter.RunMigrations(ctx, db); err != nil {
			fmt.Fprintln(os.Stderr, err)
			return 1
		}
	}
	report, err := repository.SyncVault(ctx, *vault, !*apply)
	if err == nil {
		err = json.NewEncoder(os.Stdout).Encode(report)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	return 0
}
