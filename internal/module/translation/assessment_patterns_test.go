package translation

import "testing"

func TestAssessChineseHobbiesAndWakeUpTime(t *testing.T) {
	tests := []struct {
		name, source, reference, answer string
		want                            AssessmentResult
		issue                           AssessmentIssue
	}{
		{"hobby wording", "趣味は音楽を聴くことです。", "爱好是听音乐。", "兴趣是听音乐。", AssessmentEquivalent, ""},
		{"another hobby", "趣味は本を読むことです。", "爱好是读书。", "兴趣是看书。", AssessmentEquivalent, ""},
		{"explicit first person hobby", "私の趣味は映画を見ることです。", "爱好是看电影。", "我的兴趣是观看电影。", AssessmentEquivalent, ""},
		{"different hobby", "趣味は音楽を聴くことです。", "爱好是听音乐。", "兴趣是看电影。", AssessmentMeaningChanged, "activity"},
		{"changed hobby owner", "趣味は音楽を聴くことです。", "爱好是听音乐。", "他的兴趣是听音乐。", AssessmentUnrecognized, ""},
		{"extra hobby", "趣味は音楽を聴くことです。", "爱好是听音乐。", "兴趣是听音乐和看电影。", AssessmentUnrecognized, ""},
		{"unlisted activity", "趣味は音楽を聴くことです。", "爱好是听音乐。", "兴趣是听歌剧。", AssessmentUnrecognized, ""},
		{"ambiguous genre", "趣味は音楽を聴くことです。", "爱好是听音乐。", "兴趣是听歌。", AssessmentUnrecognized, ""},
		{"conflicting reference", "趣味は音楽を聴くことです。", "爱好是看电影。", "兴趣是读书。", AssessmentUnrecognized, ""},
		{"quoted expression", "「趣味は音楽を聴くことです」と言いました。", "他说爱好是听音乐。", "他说兴趣是听音乐。", AssessmentUnrecognized, ""},
		{"morning wording", "毎朝、七時に起きます。", "每天早上七点起床。", "每天早晨7点起床。", AssessmentEquivalent, ""},
		{"different hour", "毎朝、七時に起きます。", "每天早上七点起床。", "每天早晨8点起床。", AssessmentMeaningChanged, "time"},
		{"different half hour", "毎朝、七時半に起きます。", "每天早上七点半起床。", "每天早晨7点起床。", AssessmentMeaningChanged, "time"},
		{"approximate time", "毎朝、七時ごろに起きます。", "每天早上大约七点起床。", "每天早晨8点起床。", AssessmentUnrecognized, ""},
		{"time conflicts with source reference", "毎朝、七時に起きます。", "每天早上八点起床。", "每天早晨9点起床。", AssessmentUnrecognized, ""},
		{"habit missing", "毎朝、七時に起きます。", "每天早上七点起床。", "早晨7点起床。", AssessmentUnrecognized, ""},
		{"different event", "毎朝、七時に起きます。", "每天早上七点起床。", "每天早晨7点出门。", AssessmentUnrecognized, ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := AssessTranslation(string(DirectionJP2CN), tc.source, tc.reference, tc.answer)
			if got.Result != tc.want || got.Issue != tc.issue {
				t.Errorf("assessment = %+v, want result %s and issue %s", got, tc.want, tc.issue)
			}
		})
	}
}
