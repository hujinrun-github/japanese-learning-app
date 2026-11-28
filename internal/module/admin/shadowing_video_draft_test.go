package admin

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestParseShadowingSubtitles(t *testing.T) {
	for _, tc := range []struct {
		name, input string
		want        string
		start, end  int64
	}{
		{"SRT UTF-8 BOM and CRLF", "\uFEFF1\r\n00:00:01,250 --> 00:00:03,020\r\n日本語を\r\n勉強します。\r\n", "日本語を 勉強します。", 1250, 3020},
		{"WebVTT cue settings", "WEBVTT\n\nNOTE annotation\n\ncue-1\n00:01.250 --> 00:03.020 align:start\n日本語です。\n", "日本語です。", 1250, 3020},
		{"invalid timing", "1\n00:00:03,000 --> 00:00:01,000\n日本語です。", "", 0, 0},
		{"overlap", "1\n00:00:01,000 --> 00:00:03,000\n一つ。\n\n2\n00:00:02,000 --> 00:00:04,000\n二つ。", "", 0, 0},
		{"no timings", "日本語です。", "", 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sentences, err := parseShadowingSubtitles(tc.input)
			if tc.want == "" {
				if err == nil {
					t.Fatalf("accepted invalid subtitles: %+v", sentences)
				}
				return
			}
			if err != nil || len(sentences) != 1 {
				t.Fatalf("sentences = %+v, error = %v", sentences, err)
			}
			got := sentences[0]
			if got.Japanese != tc.want || got.StartMS != tc.start || got.EndMS != tc.end {
				t.Fatalf("sentence = %+v", got)
			}
		})
	}
}

func TestGenerateShadowingVideoDraftRequiresTimedASRForVideoOnly(t *testing.T) {
	db := openShadowingMaterialsTestDB(t)
	h := NewHandler(HandlerConfig{AdminToken: "test", ShadowingMaterialsDB: db}).RegisterRoutes()
	req := httptest.NewRequest(http.MethodPost, "/api/admin/shadowing/materials/video-drafts", strings.NewReader(`{"video_object_id":1}`))
	req.Header.Set("Authorization", "Bearer test")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "SPEAKING_ASR_URL") {
		t.Fatalf("response = %d %s", rec.Code, rec.Body.String())
	}
}
