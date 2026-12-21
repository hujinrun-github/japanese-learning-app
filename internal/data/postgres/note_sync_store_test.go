package postgres

import (
	"errors"
	"testing"

	"japanese-learning-app/internal/module/notesync"

	"japanese-learning-app/internal/store"
)

func TestNoteSyncStoreListTargetsReturnsEmptyCollection(t *testing.T) {
	db := newMigratedPostgresTestDB(t)
	noteSyncStore := NewNoteSyncStore(db, store.StoreDeps{})

	targets, err := noteSyncStore.ListTargets(999)
	if err != nil {
		t.Fatalf("ListTargets() error = %v", err)
	}
	if targets == nil {
		t.Fatal("ListTargets() = nil, want an empty collection")
	}
	if len(targets) != 0 {
		t.Fatalf("len(ListTargets()) = %d, want 0", len(targets))
	}
}

func TestNoteSyncStateJoinedQueries(t *testing.T) {
	s := NewNoteSyncStore(newMigratedPostgresTestDB(t), store.StoreDeps{})
	for _, tc := range []struct {
		name string
		get  func() (*notesync.SyncState, error)
	}{
		{"note", func() (*notesync.SyncState, error) { return s.GetState(1, 2, 3) }},
		{"page", func() (*notesync.SyncState, error) { return s.GetStateByPage(1, 3, "local-only") }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := tc.get()
			if !errors.Is(err, notesync.ErrStateNotFound) || got != nil {
				t.Fatalf("empty joined state: got %v, %v", got, err)
			}
		})
	}
	if states, err := s.ListStates(1, 3); err != nil || len(states) != 0 {
		t.Fatalf("ListStates: got %v, %v", states, err)
	}
}
