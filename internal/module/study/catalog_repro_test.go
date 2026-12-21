//go:build studyrepro

package study

import "testing"

// Invalid media references must be rejected before the catalog is published.
func TestV2ReproMissingRecording(t *testing.T) {
	for _, tc := range []struct{ id, track string }{
		{"place1", "missing-blind"},
		{"dict01", "missing-line"},
		{"voice1", "testL9"},
	} {
		t.Run(tc.id, func(t *testing.T) {
			c, err := loadCatalog()
			if err != nil {
				t.Fatal(err)
			}
			q := c.Items[tc.id]
			q.Track = tc.track
			c.Items[q.ID] = q
			if validate(c) == nil {
				t.Fatalf("preflight accepted %s.Track=%q without playable media", tc.id, tc.track)
			}
		})
	}
}
