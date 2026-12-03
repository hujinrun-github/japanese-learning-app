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
			if got := AssessTranslation(tc.direction, "", tc.reference, tc.answer).Result; string(got) != tc.want {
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
		{
			name: "romantic description with equivalent wording and politeness", direction: "cn2jp",
			source: "他是个多情的人。", reference: "彼は惚れっぽい人だ。", answer: "彼は多情な人です。",
			want: AssessmentEquivalent,
		},
		{
			name: "romantic description in kana", direction: "cn2jp",
			source: "她是一个多情的人。", reference: "彼女は多情な人だ。", answer: "彼女はほれっぽいひとです。",
			want: AssessmentEquivalent,
		},
		{
			name: "romantic description with changed participant", direction: "cn2jp",
			source: "他是个多情的人。", reference: "彼は惚れっぽい人だ。", answer: "彼女は多情な人です。",
			want: AssessmentMeaningChanged, issue: AssessmentIssueParticipant,
		},
		{
			name: "do not generalize romantic wording to other prompts", direction: "cn2jp",
			source: "他是个感情丰富的人。", reference: "彼は多情な人だ。", answer: "彼は惚れっぽい人です。",
			want: AssessmentUnrecognized,
		},
		{
			name: "romantic description with changed tense", direction: "cn2jp",
			source: "他是个多情的人。", reference: "彼は惚れっぽい人だ。", answer: "彼は多情な人でした。",
			want: AssessmentUnrecognized,
		},
		{
			name: "romantic description with added meaning", direction: "cn2jp",
			source: "他是个多情的人。", reference: "彼は惚れっぽい人だ。", answer: "彼は浮気性の人です。",
			want: AssessmentUnrecognized,
		},
		{
			name: "campus alcohol prohibition", direction: "cn2jp",
			source: "在校园内饮酒是被禁止的。", reference: "キャンパス内での飲酒は禁止されている。", answer: "学校の中で酒を飲むのが禁止です。",
			want: AssessmentEquivalent,
		},
		{
			name: "permission is not prohibition", direction: "cn2jp",
			source: "在校园内饮酒是被禁止的。", reference: "キャンパス内での飲酒は禁止されている。", answer: "学校の中で酒を飲んでもいいです。",
			want: AssessmentUnrecognized,
		},
		{
			name: "request not to say something", direction: "jp2cn",
			source: "お願いだからそんなこと言わないで。", reference: "请你不要说这个。", answer: "请不要说那样的话。",
			want: AssessmentEquivalent,
		},
		{
			name: "request with a different addressee", direction: "jp2cn",
			source: "お願いだからそんなこと言わないで。", reference: "请你不要说这个。", answer: "请他不要说那样的话。",
			want: AssessmentUnrecognized,
		},
		{
			name: "Chinese additive conjunction", direction: "jp2cn",
			source: "彼は遅刻したばかりか、謝りもしませんでした。", reference: "他不但迟到，连道歉都没有。", answer: "他不仅迟到，连道歉都没有。",
			want: AssessmentEquivalent,
		},
		{
			name: "Chinese additive conjunction for bakaridenaku", direction: "jp2cn",
			source: "読書は知識を増やすばかりでなく、想像力を育てる力もある。", reference: "读书不仅能增长知识，还能培养想象力。", answer: "读书不但能增长知识，还能培养想象力。",
			want: AssessmentEquivalent,
		},
		{
			name: "Chinese wording for no way to do something", direction: "jp2cn",
			source: "口座番号が分からず、送金しようがない。", reference: "不知道账号，想汇款也没有办法。", answer: "不知道账号，想汇款也没办法。",
			want: AssessmentEquivalent,
		},
		{
			name: "Chinese bus wording preserves the same transport", direction: "jp2cn",
			source: "ニックはバスに間に合うように急いだ。", reference: "尼克急忙地赶上了公共汽车。", answer: "尼克急忙地赶上了公交车。",
			want: AssessmentEquivalent,
		},
		{
			name: "similar looking conjunctions without additive context", direction: "jp2cn",
			source: "「不但」を使って例を挙げてください。", reference: "请用「不但」举个例子。", answer: "请用「不仅」举个例子。",
			want: AssessmentUnrecognized,
		},
		{
			name: "common Japanese kanji and kana spellings", direction: "cn2jp",
			source: "最近，在公园玩耍的孩子少了。", reference: "最近、公園で遊ぶ子供が減った。", answer: "最近、公園で遊ぶ子どもが減った。",
			want: AssessmentEquivalent,
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := AssessTranslation(tc.direction, tc.source, tc.reference, tc.answer)
			if got.Result != tc.want || got.Issue != tc.issue {
				t.Fatalf("assessment = %q (%q), want %q (%q)", got.Result, got.Issue, tc.want, tc.issue)
			}
		})
	}
}

func TestJapaneseRegisterVariants(t *testing.T) {
	tests := []struct {
		name, reference, answer string
		want                    AssessmentResult
	}{
		{"negative verb with polite copula", "彼は詩人にすぎない。", "彼は詩人にすぎないです。", AssessmentEquivalent},
		{"nominal predicate", "彼は詩人だ。", "彼は詩人です。", AssessmentEquivalent},
		{"past copula", "学校の先生でした。", "学校の先生だった。", AssessmentEquivalent},
		{"copula after obligation", "君はもう少し早く来るべきだった。", "君はもう少し早く来るべきでした。", AssessmentEquivalent},
		{"copula after particle", "聞こえる音は時計のカチカチという音だけだった。", "聞こえる音は時計のカチカチという音だけでした。", AssessmentEquivalent},
		{"copula with adverb predicate", "上司の反応は今ひとつだった。", "上司の反応は今ひとつでした。", AssessmentEquivalent},
		{"copula after verbal noun", "あの言葉は大きな励ましだった。", "あの言葉は大きな励ましでした。", AssessmentEquivalent},
		{"verb", "駅から学校まで歩いて十分かかります。", "駅から学校まで歩いて十分かかる。", AssessmentEquivalent},
		{"verb with alternate dictionary forms", "危険区域への立ち入りは慎重を要する。", "危険区域への立ち入りは慎重を要します。", AssessmentEquivalent},
		{"progressive", "これに対して、農村の人口は減り続けている。", "これに対して、農村の人口は減り続けています。", AssessmentEquivalent},
		{"past verb", "提案を読んだ。", "提案を読みました。", AssessmentEquivalent},
		{"negative verb", "この店では使わない。", "この店では使いません。", AssessmentEquivalent},
		{"past negative verb", "提案を読まなかった。", "提案を読みませんでした。", AssessmentEquivalent},
		{"past adjective", "試験は難しかった。", "試験は難しかったです。", AssessmentEquivalent},
		{"negative adjective", "この本は高くない。", "この本は高くないです。", AssessmentEquivalent},
		{"verb tense matters", "提案を読んだ。", "提案を読みます。", AssessmentUnrecognized},
		{"copula tense matters", "学校の先生だ。", "学校の先生でした。", AssessmentUnrecognized},
		{"same-register polarity comparison still applies", "この店では使います。", "この店では使いません。", AssessmentMeaningChanged},
		{"different-register polarity is not equivalent", "この店では使う。", "この店では使いません。", AssessmentUnrecognized},
		{"progressive aspect matters", "農村の人口は減っている。", "農村の人口は減ります。", AssessmentUnrecognized},
		{"similar reading with different verb", "髪を切る。", "髪を着ます。", AssessmentUnrecognized},
		{"subjects still match", "彼は詩人だ。", "彼女は詩人です。", AssessmentUnrecognized},
		{"past verb suffix is not a copula", "提案を読んだ。", "提案を読んです。", AssessmentUnrecognized},
		{"invalid past conjugation", "提案を読みました。", "提案を読んた。", AssessmentUnrecognized},
		{"question is not a statement", "彼は詩人だ。", "彼は詩人です？", AssessmentUnrecognized},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := AssessTranslation("cn2jp", "", tc.reference, tc.answer).Result; got != tc.want {
				t.Fatalf("assessment = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestChineseTimeAndNumberEquivalence(t *testing.T) {
	tests := []struct {
		name, reference, answer string
		want                    AssessmentResult
	}{
		{"reported lesson answer", "每天早上七点起床。", "每天早上，7点起床。", AssessmentEquivalent},
		{"optional time comma", "每天早上七点起床。", "每天早上，七点起床。", AssessmentEquivalent},
		{"Arabic time", "每天早上七点起床。", "每天早上7点起床。", AssessmentEquivalent},
		{"time comma in reference", "每天早上，七点起床。", "每天早上7点起床。", AssessmentEquivalent},
		{"spaces around time", "每天早上七点起床。", "每天早上， ７ 点起床。", AssessmentEquivalent},
		{"space before clock time", "每天早上七点起床。", "每天早上 7 点起床。", AssessmentEquivalent},
		{"other lesson time", "大约十一点睡觉。", "大约11点睡觉。", AssessmentEquivalent},
		{"half hour", "八点半去学校。", "8点半去学校。", AssessmentEquivalent},
		{"measured amount", "这件衬衫是两千五百日元。", "这件衬衫是2500日元。", AssessmentEquivalent},
		{"different time", "每天早上七点起床。", "每天早上，8点起床。", AssessmentMeaningChanged},
		{"changed day period", "每天早上七点起床。", "每天晚上，7点起床。", AssessmentUnrecognized},
		{"omitted frequency", "每天早上七点起床。", "早上，7点起床。", AssessmentUnrecognized},
		{"changed negation", "每天早上七点起床。", "每天早上，7点不起床。", AssessmentUnrecognized},
		{"question", "每天早上七点起床。", "每天早上，7点起床？", AssessmentUnrecognized},
		{"numeric comma is preserved", "价格是十二元。", "价格是1,2元。", AssessmentUnrecognized},
		{"polarity comma is preserved", "不，要去。", "不要去。", AssessmentUnrecognized},
		{"ambiguous adjacent numerals", "我买了三十四本书。", "我买了三四本书。", AssessmentUnrecognized},
		{"counter preserves following word", "他有一个儿子。", "他有1个子。", AssessmentUnrecognized},
		{"different decimal", "价格是十五元。", "价格是1.5元。", AssessmentUnrecognized},
		{"different sign", "温度是五度。", "温度是-5度。", AssessmentUnrecognized},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got := AssessTranslation("jp2cn", "毎朝、七時に起きます。", tc.reference, tc.answer)
			if got.Result != tc.want {
				t.Fatalf("assessment = %q, want %q", got.Result, tc.want)
			}
		})
	}
}

func TestChineseApproximateClockEquivalence(t *testing.T) {
	tests := []struct {
		name, source, reference, answer string
		want                            AssessmentResult
	}{
		{"reported final lesson sentence", "十一時ごろに寝ます。", "大约十一点睡觉。", "11点左右睡觉。", AssessmentEquivalent},
		{"alternative approximation prefix", "十一時頃に寝ます。", "大概十一点睡觉。", "十一点左右睡觉。", AssessmentEquivalent},
		{"short approximation prefix", "11時ごろに寝ます。", "约11点睡觉。", "11点左右睡觉。", AssessmentEquivalent},
		{"half hour", "十一時半ごろに寝ます。", "大约十一点半睡觉。", "11点半左右睡觉。", AssessmentEquivalent},
		{"reverse reference wording", "十一時ごろに寝ます。", "十一点左右睡觉。", "大约11点睡觉。", AssessmentEquivalent},
		{"changed time", "十一時ごろに寝ます。", "大约十一点睡觉。", "12点左右睡觉。", AssessmentUnrecognized},
		{"omitted approximation", "十一時ごろに寝ます。", "大约十一点睡觉。", "11点睡觉。", AssessmentUnrecognized},
		{"explicit exact time", "十一時ごろに寝ます。", "大约十一点睡觉。", "11点整睡觉。", AssessmentUnrecognized},
		{"punctual time", "十一時ごろに寝ます。", "大约十一点睡觉。", "11点准时睡觉。", AssessmentUnrecognized},
		{"changed action", "十一時ごろに寝ます。", "大约十一点睡觉。", "11点左右起床。", AssessmentUnrecognized},
		{"changed polarity", "十一時ごろに寝ます。", "大约十一点睡觉。", "11点左右不睡觉。", AssessmentUnrecognized},
		{"question remains a question", "十一時ごろに寝ます。", "大约十一点睡觉。", "11点左右睡觉？", AssessmentUnrecognized},
		{"source without approximate time", "十一時に寝ます。", "大约十一点睡觉。", "11点左右睡觉。", AssessmentUnrecognized},
		{"age approximation is not clock time", "十一歳ごろに始めました。", "大约十一点开始。", "11点左右开始。", AssessmentUnrecognized},
		{"unparsed minute component is preserved", "十一時ごろに寝ます。", "大约11点五分睡觉。", "11点左右五分睡觉。", AssessmentUnrecognized},
		{"time range is distinct", "十一時ごろに寝ます。", "大约十一点睡觉。", "10点到11点睡觉。", AssessmentUnrecognized},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := AssessTranslation("jp2cn", tc.source, tc.reference, tc.answer).Result; got != tc.want {
				t.Errorf("assessment = %q, want %q", got, tc.want)
			}
		})
	}
}
