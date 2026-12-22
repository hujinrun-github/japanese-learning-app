package httputil

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWriteLargeJSONSkipsSmallAndExternallyEncodedResponses(t *testing.T) {
	for _, tc := range []struct {
		encoding string
		size     int
	}{{"", 40}, {"br", 2048}, {"gzip", 2048}} {
		req := httptest.NewRequest("GET", "/", nil)
		req.Header.Set("Accept-Encoding", "gzip")
		rec := httptest.NewRecorder()
		rec.Header().Set("Vary", "Origin")
		if tc.encoding != "" {
			rec.Header().Set("Content-Encoding", tc.encoding)
		}
		WriteLargeJSON(rec, req, strings.Repeat("x", tc.size))
		// With an outer encoder, the underlying writer still expects plain JSON.
		if rec.Header().Get("Content-Encoding") != tc.encoding || !json.Valid(rec.Body.Bytes()) || strings.Join(rec.Header().Values("Vary"), ",") != "Origin,Accept-Encoding" {
			t.Errorf("encoding=%q size=%d headers=%v", tc.encoding, tc.size, rec.Header())
		}
	}
}
