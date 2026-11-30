package translation

import "testing"

func TestAssessTranslation(t *testing.T) {
	tests := []struct {
		name, direction, reference, answer string
		want                               string
	}{
		{"formatting", "jp2cn", "你好。", " 你 好！ ", "reference_match"},
		{"Japanese bus fare paraphrase", "cn2jp", "バス賃はいくらですか？", "バスの運賃はいくらでしょうか。", "equivalent"},
		{"Chinese bus fare paraphrase", "jp2cn", "公车票价多少？", "公交车的票价是多少钱？", "equivalent"},
		{"same regret expressed differently", "jp2cn", "如果没下雨，我就去钓鱼了。", "要是没有下雨，我就去钓鱼了。", "equivalent"},
		{"negation changes meaning", "jp2cn", "我今天不去。", "我今天要去。", "meaning_changed"},
		{"Chinese voice paraphrase", "jp2cn", "他说得很大声。", "他用非常大的声音说话。", "equivalent"},
		{"Chinese voice paraphrase with adverb", "jp2cn", "她讲话很大声。", "她很大声地说话。", "equivalent"},
		{"quiet and loud stay distinct", "jp2cn", "她说得很大声。", "她用很小的声音讲话了。", "unrecognized"},
		{"speaker direction stays distinct", "jp2cn", "她说得很大声。", "我很大声地说话。", "unrecognized"},
		{"Japanese polite existence", "cn2jp", "玄関に猫がいる。", "玄関に猫がいます。", "equivalent"},
		{"Japanese polite past existence", "cn2jp", "駅に本屋があった。", "駅に本屋がありました。", "equivalent"},
		{"Japanese tense stays distinct", "cn2jp", "駅に本屋があった。", "駅に本屋があります。", "unrecognized"},
		{"Japanese opposite existence with different politeness", "cn2jp", "玄関に猫がいない。", "玄関に猫がいます。", "meaning_changed"},
		{"Japanese polarity changes meaning", "cn2jp", "今日は行きません。", "今日は行きます。", "meaning_changed"},
		{"unclear polarity remains unrecognized", "jp2cn", "我不觉得他会来。", "我觉得他不会来。", "unrecognized"},
		{"missing qualifier", "jp2cn", "我今天只买了一本书。", "我买了一本书。", "unrecognized"},
		{"do not merge different financial amounts", "jp2cn", "温度是-5度。", "温度是5度。", "unrecognized"},
		{"do not merge different decimals", "jp2cn", "价格是1.5元。", "价格是15元。", "unrecognized"},
		{"do not merge separated digits", "jp2cn", "编号是1 2。", "编号是12。", "unrecognized"},
		{"question and statement", "jp2cn", "你今天来？", "你今天来。", "unrecognized"},
		{"addition changes meaning", "cn2jp", "バス賃はいくらですか？", "今日のバス代はいくらですか？", "unrecognized"},
		{"missing reference", "cn2jp", "", "こんにちは。", "no_reference"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := assessTranslation(tc.direction, "", tc.reference, tc.answer).Result; string(got) != tc.want {
				t.Errorf("assessment = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestAssessTranslationWithSource(t *testing.T) {
	tests := []struct {
		name, direction, source, reference, answer string
		want                                       AssessmentResult
		issue                                      AssessmentIssue
	}{
		{
			name: "completed Chinese paraphrase", direction: "jp2cn",
			source: "彼はとても大きな声で話した。", reference: "他说得很大声。", answer: "他用非常大的声音说话了。",
			want: AssessmentEquivalent,
		},
		{
			name: "completed Chinese answer for habitual source", direction: "jp2cn",
			source: "彼はとても大きな声で話します。", reference: "他说得很大声。", answer: "他用非常大的声音说话了。",
			want: AssessmentUnrecognized,
		},
		{
			name: "gender change in Chinese", direction: "jp2cn",
			source: "彼はとても大きな声で話した。", reference: "他说得很大声。", answer: "她用非常大的声音说话了。",
			want: AssessmentMeaningChanged, issue: AssessmentIssueParticipant,
		},
		{
			name: "no inferred gender penalty when Japanese leaves it open", direction: "jp2cn",
			source: "とても大きな声で話した。", reference: "他说得很大声。", answer: "她用非常大的声音说话了。",
			want: AssessmentUnrecognized,
		},
		{
			name: "do not penalize a learner for correcting the reference participant", direction: "cn2jp",
			source: "为什么她要做这种事情呢？", reference: "何で彼はそんなことをしたのか。", answer: "なぜ彼女はそんなことをしたんですか。",
			want: AssessmentUnrecognized,
		},
		{
			name: "tool question is not a reason question", direction: "cn2jp",
			source: "你是用什么开的门？", reference: "何でドアを開けたんですか。", answer: "なぜドアを開けたんですか。",
			want: AssessmentUnrecognized,
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := assessTranslation(tc.direction, tc.source, tc.reference, tc.answer)
			if got.Result != tc.want || got.Issue != tc.issue {
				t.Fatalf("assessment = %q (%q), want %q (%q)", got.Result, got.Issue, tc.want, tc.issue)
			}
		})
	}
}
