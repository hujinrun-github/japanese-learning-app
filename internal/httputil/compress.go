package httputil

import (
	"compress/gzip"
	"encoding/json"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
)

// WriteLargeJSON negotiates compression for endpoints returning large snapshots.
func WriteLargeJSON(w http.ResponseWriter, r *http.Request, v any) {
	h := w.Header()
	h.Add("Vary", "Accept-Encoding")
	if h.Get("Content-Encoding") != "" || !acceptsGzip(strings.Join(r.Header.Values("Accept-Encoding"), ",")) {
		WriteJSON(w, http.StatusOK, v)
		return
	}
	raw, err := json.Marshal(v)
	if err != nil {
		slog.Error("encode response", "error", err)
		WriteError(w, 500, "ERR_INTERNAL", "response unavailable", "")
		return
	}
	h.Set("Content-Type", "application/json; charset=utf-8")
	if len(raw) < 1024 {
		if _, err = w.Write(raw); err != nil {
			slog.Error("write response", "error", err)
		}
		return
	}
	h.Del("Content-Length")
	h.Set("Content-Encoding", "gzip")
	z := gzip.NewWriter(w)
	if _, err = z.Write(raw); err != nil {
		slog.Error("compress response", "error", err)
	}
	if err = z.Close(); err != nil {
		slog.Error("finish compression", "error", err)
	}
}

func acceptsGzip(header string) bool {
	wildcard := false
	for _, v := range strings.Split(strings.ToLower(header), ",") {
		name, params, _ := strings.Cut(v, ";")
		name = strings.TrimSpace(name)
		if name != "gzip" && name != "*" {
			continue
		}
		ok := true
		for _, param := range strings.Split(params, ";") {
			k, value, _ := strings.Cut(param, "=")
			if strings.TrimSpace(k) == "q" {
				q, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
				ok = err == nil && q > 0 && q <= 1
			}
		}
		if name == "gzip" {
			return ok
		}
		wildcard = ok
	}
	return wildcard
}
