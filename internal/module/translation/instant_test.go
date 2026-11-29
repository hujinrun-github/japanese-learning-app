package translation_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"japanese-learning-app/internal/module/translation"
	"japanese-learning-app/internal/module/user"
)

func TestInstantTranslationHTTP(t *testing.T) {
	const secret = "instant-translation-test"
	token, _, err := user.SignToken(1, secret, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, body, text, detected, from, to, target, key, errorCode string
		status, upstreamStatus                                       int
		noAuth, disabled, lowConfidence, invalidOutput, emptyOutput  bool
	}{
		{name: "auto Japanese with line break", body: `{"text":"君に会えて\nうれしかったです。","direction":"auto"}`, text: "君に会えて\nうれしかったです。", detected: "ja", from: "ja", to: "zh", target: "zh", key: "test-libretranslate-key", status: 200},
		{name: "auto simplified Chinese by default", body: `{"text":"谢谢你"}`, text: "谢谢你", detected: "zh-Hans", from: "zh", to: "ja", target: "ja", status: 200},
		{name: "auto traditional Chinese", body: `{"text":"謝謝你","direction":"auto"}`, text: "謝謝你", detected: "zh-Hant", from: "zt", to: "ja", target: "ja", status: 200},
		{name: "explicit Japanese bypasses detection", body: `{"text":" 東京駅 ","direction":"ja_to_zh"}`, text: "東京駅", from: "ja", to: "zh", target: "zh", status: 200},
		{name: "explicit Chinese bypasses detection", body: `{"text":"谢谢！","direction":"zh_to_ja"}`, text: "谢谢！", from: "zh", to: "ja", target: "ja", status: 200},
		{name: "unrelated language requires manual direction", body: `{"text":"Hello!","direction":"auto"}`, text: "Hello!", detected: "en", status: 422, errorCode: "ERR_TRANSLATION_LANGUAGE"},
		{name: "zero confidence requires manual direction", body: `{"text":"12345","direction":"auto"}`, text: "12345", detected: "ja", lowConfidence: true, status: 422, errorCode: "ERR_TRANSLATION_LANGUAGE"},
		{name: "login required", noAuth: true, status: 401},
		{name: "missing endpoint", body: `{"text":"谢谢","direction":"auto"}`, disabled: true, status: 503, errorCode: "ERR_TRANSLATION_DISABLED"},
		{name: "reject blank", body: `{"text":"   ","direction":"auto"}`, status: 400},
		{name: "reject wrong direction", body: `{"text":"谢谢","direction":"en"}`, status: 400},
		{name: "reject text over character budget", body: fmt.Sprintf(`{"text":%q,"direction":"auto"}`, strings.Repeat("日", 2001)), status: 400},
		{name: "reject multiple objects", body: `{"text":"谢谢","direction":"auto"}{}`, status: 400},
		{name: "reject malformed translation", body: `{"text":"谢谢","direction":"zh_to_ja"}`, text: "谢谢", from: "zh", to: "ja", invalidOutput: true, status: 502},
		{name: "reject empty translation", body: `{"text":"谢谢","direction":"zh_to_ja"}`, text: "谢谢", from: "zh", to: "ja", emptyOutput: true, status: 502},
		{name: "LibreTranslate rate limit is surfaced", body: `{"text":"谢谢","direction":"zh_to_ja"}`, text: "谢谢", from: "zh", to: "ja", upstreamStatus: 429, status: 429, errorCode: "ERR_TRANSLATION_BUSY"},
		{name: "provider error is sanitized", body: `{"text":"谢谢","direction":"zh_to_ja"}`, text: "谢谢", from: "zh", to: "ja", upstreamStatus: 403, status: 502},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var calls []string
			var lock sync.Mutex
			provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				lock.Lock()
				calls = append(calls, r.URL.Path)
				lock.Unlock()
				if r.Method != http.MethodPost || r.URL.RawQuery != "" || r.Header.Get("Content-Type") != "application/json" {
					t.Errorf("unexpected LibreTranslate request: %s %s", r.Method, r.URL)
				}
				var input struct {
					Text   string `json:"q"`
					APIKey string `json:"api_key"`
					Source string `json:"source"`
					Target string `json:"target"`
					Format string `json:"format"`
				}
				if err := json.NewDecoder(r.Body).Decode(&input); err != nil || input.Text != tc.text {
					t.Errorf("LibreTranslate text = %q, err = %v, want %q", input.Text, err, tc.text)
				}
				if input.APIKey != tc.key {
					t.Error("LibreTranslate key did not match configuration")
				}
				w.Header().Set("Content-Type", "application/json")
				switch r.URL.Path {
				case "/translation-service/detect":
					if input.Source != "" || input.Target != "" || input.Format != "" {
						t.Error("detection request contains translation parameters")
					}
					confidence := 96.3
					if tc.lowConfidence {
						confidence = 0
					}
					fmt.Fprintf(w, `[{"language":%q,"confidence":%v},{"language":"zh-Hans","confidence":0.0}]`, tc.detected, confidence)
				case "/translation-service/translate":
					if input.Source != tc.from || input.Target != tc.to || input.Format != "text" {
						t.Errorf("unexpected translation parameters: %s to %s (%s)", input.Source, input.Target, input.Format)
					}
					switch {
					case tc.upstreamStatus != 0:
						http.Error(w, "private-provider-details", tc.upstreamStatus)
					case tc.invalidOutput:
						fmt.Fprint(w, "invalid JSON")
					case tc.emptyOutput:
						fmt.Fprint(w, `{"translatedText":" "}`)
					default:
						fmt.Fprint(w, `{"translatedText":"译文\n第二行"}`)
					}
				default:
					t.Errorf("unexpected LibreTranslate path: %s", r.URL.Path)
					w.WriteHeader(http.StatusNotFound)
				}
			}))
			defer provider.Close()

			endpoint := provider.URL + "/translation-service/"
			if tc.disabled {
				endpoint = ""
			}
			mux := http.NewServeMux()
			translation.NewInstantHandler(endpoint, tc.key, time.Second).RegisterRoutes(mux)
			req := httptest.NewRequest(http.MethodPost, "/api/v1/translation/instant", strings.NewReader(tc.body))
			if !tc.noAuth {
				req.Header.Set("Authorization", "Bearer "+token)
			}
			rec := httptest.NewRecorder()
			user.AuthMiddleware(secret, mux).ServeHTTP(rec, req)
			if rec.Code != tc.status {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tc.status, rec.Body)
			}
			var wantCalls []string
			if tc.detected != "" {
				wantCalls = append(wantCalls, "/translation-service/detect")
			}
			if tc.to != "" {
				wantCalls = append(wantCalls, "/translation-service/translate")
			}
			lock.Lock()
			if strings.Join(calls, ",") != strings.Join(wantCalls, ",") {
				t.Errorf("LibreTranslate calls = %v, want %v", calls, wantCalls)
			}
			lock.Unlock()
			if tc.errorCode != "" && !strings.Contains(rec.Body.String(), `"code":"`+tc.errorCode+`"`) {
				t.Errorf("expected error %s, got %s", tc.errorCode, rec.Body)
			}
			if tc.target != "" && (!strings.Contains(rec.Body.String(), `"target_language":"`+tc.target+`"`) ||
				!strings.Contains(rec.Body.String(), `"translation":"译文\n第二行"`) || rec.Header().Get("Cache-Control") != "no-store") {
				t.Errorf("unexpected response: %s %v", rec.Body, rec.Header())
			}
			if strings.Contains(rec.Body.String(), "private-provider-details") {
				t.Error("provider body was exposed")
			}
		})
	}
}
