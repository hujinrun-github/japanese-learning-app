package translation

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"japanese-learning-app/internal/httputil"
)

const instantTextLimit = 2000

var (
	errTranslationBusy     = errors.New("LibreTranslate returned HTTP 429")
	errTranslationLanguage = errors.New("could not detect Japanese or Chinese")
)

type InstantHandler struct {
	endpoint, key string
	timeout       time.Duration
	client        *http.Client
	slots         chan struct{}
}

func NewInstantHandler(endpoint, key string, timeout time.Duration) *InstantHandler {
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	return &InstantHandler{
		endpoint: strings.TrimSpace(endpoint), key: strings.TrimSpace(key), timeout: timeout,
		client: &http.Client{
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		slots: make(chan struct{}, 4),
	}
}

type instantInput struct {
	Text      string `json:"text"`
	Direction string `json:"direction"`
}

type instantResult struct {
	Translation    string `json:"translation"`
	TargetLanguage string `json:"target_language"`
}

func (h *InstantHandler) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/v1/translation/instant", h.handle)
}

func (h *InstantHandler) handle(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	uid, ok := getUserID(w, r)
	if !ok {
		return
	}
	requestID := r.Header.Get("X-Request-ID")
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	decoder.DisallowUnknownFields()
	var input instantInput
	if err := decoder.Decode(&input); err != nil {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid translation input", requestID)
		return
	}
	if err := decoder.Decode(new(any)); !errors.Is(err, io.EOF) {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "expected one translation request", requestID)
		return
	}
	input.Text = strings.TrimSpace(input.Text)
	length := utf8.RuneCountInString(input.Text)
	if length == 0 || length > instantTextLimit || strings.ContainsRune(input.Text, 0) {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_TRANSLATION_TEXT", "translation text must contain 1–2000 characters", requestID)
		return
	}
	if input.Direction == "" {
		input.Direction = "auto"
	}
	if input.Direction != "auto" && input.Direction != "ja_to_zh" && input.Direction != "zh_to_ja" {
		httputil.WriteError(w, http.StatusBadRequest, "ERR_BAD_REQUEST", "invalid translation direction", requestID)
		return
	}
	if h.endpoint == "" {
		httputil.WriteError(w, http.StatusServiceUnavailable, "ERR_TRANSLATION_DISABLED", "instant translation is not configured", requestID)
		return
	}
	select {
	case h.slots <- struct{}{}:
		defer func() { <-h.slots }()
	default:
		httputil.WriteError(w, http.StatusTooManyRequests, "ERR_TRANSLATION_BUSY", "instant translation is busy", requestID)
		return
	}
	slog.DebugContext(r.Context(), "instant translation requested", "user_id", uid, "direction", input.Direction, "characters", length)
	ctx, cancel := context.WithTimeout(r.Context(), h.timeout)
	defer cancel()
	result, err := h.translate(ctx, input)
	if err != nil {
		if r.Context().Err() != nil {
			return
		}
		switch {
		case errors.Is(err, errTranslationLanguage):
			httputil.WriteError(w, http.StatusUnprocessableEntity, "ERR_TRANSLATION_LANGUAGE", "choose Japanese or Chinese as the source language", requestID)
		case errors.Is(err, errTranslationBusy):
			httputil.WriteError(w, http.StatusTooManyRequests, "ERR_TRANSLATION_BUSY", "instant translation is busy", requestID)
		case errors.Is(err, context.DeadlineExceeded):
			httputil.WriteError(w, http.StatusGatewayTimeout, "ERR_TRANSLATION_TIMEOUT", "instant translation timed out", requestID)
		default:
			slog.ErrorContext(r.Context(), "LibreTranslate request failed", "user_id", uid, "err", err)
			httputil.WriteError(w, http.StatusBadGateway, "ERR_TRANSLATION_PROVIDER", "instant translation is temporarily unavailable", requestID)
		}
		return
	}
	slog.DebugContext(r.Context(), "instant translation completed", "user_id", uid, "target_language", result.TargetLanguage)
	httputil.WriteJSON(w, http.StatusOK, httputil.APIResponse{Data: result, RequestID: requestID})
}

type libreTranslateInput struct {
	Text   string `json:"q"`
	APIKey string `json:"api_key,omitempty"`
	Source string `json:"source,omitempty"`
	Target string `json:"target,omitempty"`
	Format string `json:"format,omitempty"`
}

func (h *InstantHandler) translate(ctx context.Context, input instantInput) (instantResult, error) {
	source := "ja"
	switch input.Direction {
	case "zh_to_ja":
		source = "zh"
	case "auto":
		detected, err := h.detectLanguage(ctx, input.Text)
		if err != nil {
			return instantResult{}, err
		}
		source = detected
	}
	target := "zh"
	if source != "ja" {
		target = "ja"
	}

	var response struct {
		TranslatedText string `json:"translatedText"`
	}
	request := libreTranslateInput{Text: input.Text, Source: source, Target: target, Format: "text"}
	if err := h.providerRequest(ctx, "translate", request, &response); err != nil {
		return instantResult{}, err
	}
	translated := strings.TrimSpace(response.TranslatedText)
	if translated == "" {
		return instantResult{}, errors.New("LibreTranslate returned an empty translation")
	}
	return instantResult{Translation: translated, TargetLanguage: target}, nil
}

func (h *InstantHandler) detectLanguage(ctx context.Context, text string) (string, error) {
	var detections []struct {
		Language   string  `json:"language"`
		Confidence float64 `json:"confidence"`
	}
	if err := h.providerRequest(ctx, "detect", libreTranslateInput{Text: text}, &detections); err != nil {
		return "", err
	}
	// LibreTranslate lists candidates from highest to lowest confidence.
	if len(detections) > 0 && detections[0].Confidence > 0 {
		switch strings.ToLower(detections[0].Language) {
		case "ja":
			return "ja", nil
		case "zh", "zh-hans":
			return "zh", nil
		case "zt", "zh-hant":
			return "zt", nil
		}
	}
	return "", errTranslationLanguage
}

func (h *InstantHandler) providerRequest(ctx context.Context, operation string, input libreTranslateInput, result any) error {
	base, err := url.Parse(h.endpoint)
	if err != nil || base.Hostname() == "" || base.User != nil || base.ForceQuery || base.RawQuery != "" || base.Fragment != "" ||
		(base.Scheme != "http" && base.Scheme != "https") {
		return errors.New("invalid LibreTranslate base URL")
	}
	input.APIKey = h.key
	body, err := json.Marshal(input)
	if err != nil {
		return fmt.Errorf("encode LibreTranslate %s request: %w", operation, err)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base.JoinPath(operation).String(), bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("create LibreTranslate %s request: %w", operation, err)
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := h.client.Do(req)
	if err != nil {
		return fmt.Errorf("request LibreTranslate %s: %w", operation, err)
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusOK:
	case http.StatusTooManyRequests:
		return errTranslationBusy
	default:
		return fmt.Errorf("LibreTranslate %s returned HTTP %d", operation, res.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(result); err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("decode LibreTranslate %s response: %w", operation, err)
	}
	return nil
}
