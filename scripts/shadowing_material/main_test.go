package main

import (
	"strings"
	"testing"
)

func TestValidateSharedSource(t *testing.T) {
	for _, tc := range []struct {
		name      string
		src       source
		wantError bool
	}{
		{"user provided with recorded import request", source{Type: "user_supplied_file", License: "未提供权利方许可信息", PermissionNote: "用户明确要求导入其提供的本地文件"}, false},
		{"owned", source{Type: "owned", License: "owned", PermissionNote: "self recorded"}, false},
		{"missing import record", source{Type: "user_supplied_file", License: "unknown"}, true},
		{"unknown source type", source{Type: "unknown", License: "unknown", PermissionNote: "unknown"}, true},
		{"open license without URL", source{Type: "open_license", License: "CC BY", PermissionNote: "attribution"}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := validateSharedSource(tc.src); (err != nil) != tc.wantError {
				t.Fatalf("validateSharedSource() = %v, want error %v", err, tc.wantError)
			}
		})
	}
}

func TestReadSubtitles(t *testing.T) {
	for _, tc := range []struct {
		name, input string
		start, end  int64
		text        string
	}{
		{"srt", "\ufeff1\r\n00:00:02,650 --> 00:00:04,530\r\n駅弁です。\r\n", 2650, 4530, "駅弁です。"},
		{"vtt", "WEBVTT\n\n00:03.000 --> 00:04.000 align:start\n<c>日本語</c>です。\n", 3000, 4000, "日本語です。"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cues, err := readSubtitles(tc.name, []byte(tc.input))
			if err != nil || len(cues) != 1 {
				t.Fatalf("readSubtitles got %+v, %v", cues, err)
			}
			got := cues[0]
			if got.StartMS != tc.start || got.EndMS != tc.end || got.Japanese != tc.text {
				t.Fatalf("unexpected subtitle: %+v", got)
			}
		})
	}
}

func TestValidateTimeline(t *testing.T) {
	for _, tc := range []struct {
		name string
		cues []caption
		want string
	}{
		{"valid", []caption{{StartMS: 0, EndMS: 2000, Japanese: "今日は晴れ。"}, {StartMS: 2000, EndMS: 4000, Japanese: "明日も晴れ。"}}, ""},
		{"overlap", []caption{{StartMS: 0, EndMS: 2000, Japanese: "今日"}, {StartMS: 1900, EndMS: 4000, Japanese: "明日"}}, "overlaps"},
		{"outside media", []caption{{StartMS: 1, EndMS: 4001, Japanese: "今日"}}, "outside"},
		{"empty", nil, "at least one"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := validateTimeline(tc.cues, 4000)
			if tc.want == "" && err != nil || tc.want != "" && (err == nil || !strings.Contains(err.Error(), tc.want)) {
				t.Fatalf("validateTimeline got %v, want %q", err, tc.want)
			}
		})
	}
}
