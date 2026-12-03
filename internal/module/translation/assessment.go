package translation

import (
	"regexp"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
	"golang.org/x/text/width"
)

type AssessmentResult string

const (
	AssessmentReferenceMatch AssessmentResult = "reference_match"
	AssessmentEquivalent     AssessmentResult = "equivalent"
	AssessmentMeaningChanged AssessmentResult = "meaning_changed"
	AssessmentUnrecognized   AssessmentResult = "unrecognized"
	AssessmentNoReference    AssessmentResult = "no_reference"
)

type AssessmentIssue string

const (
	AssessmentIssuePolarity    AssessmentIssue = "polarity"
	AssessmentIssueParticipant AssessmentIssue = "participant"
	AssessmentIssueActivity    AssessmentIssue = "activity"
	AssessmentIssueTime        AssessmentIssue = "time"
)

// AssessTranslation compares an answer with its reference using local rules.
// The source provides context for ambiguous expressions and participants.
// Accepted answers are reviewed alternatives for the current prompt and reference.
func AssessTranslation(direction, source, reference, answer string, acceptedAnswers ...string) TranslationAssessment {
	expected := normalizeTranslation(reference)
	if expected == "" {
		return TranslationAssessment{Result: AssessmentNoReference}
	}
	submitted := normalizeTranslation(answer)
	if submitted == expected {
		return TranslationAssessment{Result: AssessmentReferenceMatch}
	}
	for _, accepted := range acceptedAnswers {
		if submitted != "" && submitted == normalizeTranslation(accepted) {
			return TranslationAssessment{Result: AssessmentEquivalent}
		}
	}

	prompt := normalizeTranslation(source)
	expectedMeaning := canonicalTranslation(direction, prompt, expected)
	submittedMeaning := canonicalTranslation(direction, prompt, submitted)
	if submittedMeaning == expectedMeaning ||
		(Direction(direction) == DirectionCN2JP && sameJapaneseRegisterVariant(expectedMeaning, submittedMeaning)) {
		return TranslationAssessment{Result: AssessmentEquivalent}
	}
	if oppositePolarity(direction, expectedMeaning, submittedMeaning) {
		return TranslationAssessment{Result: AssessmentMeaningChanged, Issue: AssessmentIssuePolarity}
	}
	if changedParticipant(direction, prompt, expectedMeaning, submittedMeaning) {
		return TranslationAssessment{Result: AssessmentMeaningChanged, Issue: AssessmentIssueParticipant}
	}
	if Direction(direction) == DirectionJP2CN {
		if result := assessChineseHobby(prompt, expectedMeaning, submittedMeaning); result.Result != "" {
			return result
		}
		if result := assessChineseWakeUpTime(prompt, expectedMeaning, submittedMeaning); result.Result != "" {
			return result
		}
	}
	return TranslationAssessment{Result: AssessmentUnrecognized}
}

func canonicalTranslation(direction, source, value string) string {
	switch Direction(direction) {
	case DirectionCN2JP:
		return canonicalJapanese(source, japaneseEquivalents.Replace(value))
	case DirectionJP2CN:
		if source == "お願いだからそんなこと言わないで" {
			switch value {
			case "请你不要说这个", "请不要说这个", "请你不要说那样的话", "请不要说那样的话":
				return "请不要说那样的话"
			}
		}
		value = chineseEquivalents.Replace(value)
		value = canonicalChineseNumbers(value)
		value = chineseTimePause.ReplaceAllString(value, "${1}${2}")
		if japaneseApproximateClock.MatchString(source) {
			value = chineseApproximateClock.ReplaceAllString(value, "${1}左右${2}")
		}
		if additiveJapanese.MatchString(source) {
			value = strings.ReplaceAll(value, "不但", "不仅")
		}
		if parts := loudSpeech.FindStringSubmatch(value); parts != nil {
			aspect := parts[2]
			if strings.HasSuffix(source, "話した") || strings.HasSuffix(source, "話しました") {
				aspect = ""
			}
			return parts[1] + "说得很大声" + aspect
		}
		for _, suffix := range []string{"票价是多少钱", "票价是多少", "票价多少錢", "票价多少钱"} {
			if prefix, ok := strings.CutSuffix(value, suffix); ok {
				return prefix + "票价多少"
			}
		}
	}
	return value
}

// Spaces and a comma after a day-period phrase are optional before a clock time.
// Keep other commas, which can separate quantities or change a negation's scope.
var chineseTimePause = regexp.MustCompile(`^((?:每天|每日|今天|明天|昨天)?(?:早上|早晨|上午|中午|下午|傍晚|晚上|夜里|凌晨)) *(?:, *)?([0-9]+点)`)

// Only a source with an explicit approximate clock time permits moving the
// approximation marker. Preserve any remaining words and unsupported minutes.
var japaneseApproximateClock = regexp.MustCompile(`[0-9零〇一二三四五六七八九十]+時(?:半)?(?:ごろ|頃)`)
var chineseApproximateClock = regexp.MustCompile(`^(?:大约|大概|约)([0-9]{1,2}点(?:半)?)([^\p{N}零〇一二两三四五六七八九十百千万亿半分秒].*|$)`)

// Normalize sentence-final polite forms of existence without altering tense,
// negation, or the distinction between animate and inanimate subjects.
var japaneseExistenceEndings = [][2]string{
	{"があります", "がある"}, {"がありません", "がない"},
	{"がありました", "があった"}, {"がありませんでした", "がなかった"},
	{"がいます", "がいる"}, {"がいません", "がいない"},
	{"がいました", "がいた"}, {"がいませんでした", "がいなかった"},
}

var easilySmittenDescription = regexp.MustCompile(`^((?:彼女|彼)[はが])(?:多情な|惚れっぽい|ほれっぽい)(?:人|ひと)(?:だ|です)$`)

func canonicalJapanese(source, value string) string {
	// 多情 can also describe depth of feeling, so scope this equivalence to the prompt.
	switch source {
	case "他是个多情的人", "他是一个多情的人", "她是个多情的人", "她是一个多情的人":
		if parts := easilySmittenDescription.FindStringSubmatch(value); parts != nil {
			return parts[1] + "惚れっぽい人だ"
		}
	case "在校园内饮酒是被禁止的":
		switch value {
		case "学校の中で酒を飲むのが禁止だ", "学校の中で酒を飲むのが禁止です":
			return "キャンパス内での飲酒は禁止されている"
		}
	}
	location := strings.TrimPrefix(source, "在")
	if strings.HasPrefix(location, "桌上") || strings.HasPrefix(location, "桌子上") {
		if rest, ok := strings.CutPrefix(value, "机の上に"); ok {
			value = "テーブルの上に" + rest
		}
	}
	if strings.HasPrefix(source, "为什么") || strings.HasPrefix(source, "为何") {
		for _, opening := range []string{"何で", "なんで", "どうして"} {
			if rest, ok := strings.CutPrefix(value, opening); ok {
				value = "なぜ" + rest
				break
			}
		}
		for _, ending := range []string{"のですか", "んですか", "のです?", "んです?", "のか?"} {
			if rest, ok := strings.CutSuffix(value, ending); ok {
				return rest + "のか"
			}
		}
	}
	for _, pair := range japaneseExistenceEndings {
		if rest, ok := strings.CutSuffix(value, pair[0]); ok {
			return rest + pair[1]
		}
	}
	return value
}

var loudSpeech = regexp.MustCompile(`^([我你他她][们們]?|大家)?(?:(?:说得|说话得?|讲话得?)(?:很|非常)大声|(?:用(?:很|非常)大的声音|(?:很|非常)大声地)(?:说话|讲话))(了)?$`)
var additiveJapanese = regexp.MustCompile(`ばかりか|ばかりでなく|うえに|上に|だけでなく|のみならず|もとより|に加えて|どころか`)

// These patterns identify a leading, explicit third-person participant after
// an optional question word. They exclude plural Chinese pronouns and 他人.
var japaneseParticipant = regexp.MustCompile(`^(?:(?:なぜ|どうして|何で)[、,]?)?(彼女|彼)[はがをにの]`)
var chineseParticipant = regexp.MustCompile(`^(?:(?:为什么|为何)[、,]?)?(她|他)(?:[^们們人]|$)`)

func changedParticipant(direction, source, reference, answer string) bool {
	if Direction(direction) != DirectionCN2JP && Direction(direction) != DirectionJP2CN {
		return false
	}
	sourcePattern, targetPattern := chineseParticipant, japaneseParticipant
	female, male := "她", "他"
	if Direction(direction) == DirectionJP2CN {
		sourcePattern, targetPattern = japaneseParticipant, chineseParticipant
		female, male = "彼女", "彼"
	}
	sourceMatch := sourcePattern.FindStringSubmatch(source)
	expected := targetPattern.FindStringSubmatchIndex(reference)
	submitted := targetPattern.FindStringSubmatchIndex(answer)
	if sourceMatch == nil || expected == nil || submitted == nil {
		return false
	}

	expectedName, submittedName := reference[expected[2]:expected[3]], answer[submitted[2]:submitted[3]]
	if expectedName == submittedName || reference[:expected[2]] != answer[:submitted[2]] ||
		reference[expected[3]:] != answer[submitted[3]:] {
		return false
	}
	// The reference must also agree with the explicit participant in the source.
	expectedFemale := expectedName == "她" || expectedName == "彼女"
	return (sourceMatch[1] == female && expectedFemale) || (sourceMatch[1] == male && !expectedFemale)
}

// Require the rest of the sentence to agree before flagging a known pair of
// opposing endings. Unmatched rewrites stay available for manual comparison.
func oppositePolarity(direction, reference, answer string) bool {
	var endings [][2]string
	switch Direction(direction) {
	case DirectionCN2JP:
		endings = [][2]string{
			{"ません", "ます"}, {"ませんでした", "ました"}, {"ではありません", "です"},
			{"がない", "がある"}, {"がなかった", "があった"}, {"がいない", "がいる"}, {"がいなかった", "がいた"},
		}
	case DirectionJP2CN:
		endings = [][2]string{{"不去", "要去"}, {"不可以", "可以"}, {"不同意", "同意"}}
	}
	for _, pair := range endings {
		for i, ending := range pair {
			if prefix, ok := strings.CutSuffix(reference, ending); ok && answer == prefix+pair[1-i] {
				return true
			}
		}
	}
	return false
}

// Prefer phrases that keep the referent and role explicit. Avoid standalone
// substitutions for ambiguous words and for particles, tense or negation.
var japaneseEquivalents = strings.NewReplacer(
	"バスの乗車料金", "バスの運賃",
	"バスの料金", "バスの運賃",
	"バス運賃", "バスの運賃",
	"バス賃", "バスの運賃",
	"バス代", "バスの運賃",
	"いくらでしょうか", "いくらですか",
	"何時から始まりますか", "何時に始まりますか",
	"冷蔵庫の中に", "冷蔵庫に",
	"子ども", "子供",
	"友だち", "友達",
)

var chineseEquivalents = strings.NewReplacer(
	"公共汽车的票价", "公交车票价",
	"公交车的票价", "公交车票价",
	"公共汽车票价", "公交车票价",
	"公车票价", "公交车票价",
	"巴士票价", "公交车票价",
	"公共汽车", "公交车",
	"要是没有下雨", "如果没下雨",
	"如果没有下雨", "如果没下雨",
	"要是没下雨", "如果没下雨",
	"什么时候", "何时",
	"自行车", "脚踏车",
	"没有办法", "没办法",
)

func normalizeTranslation(value string) string {
	value = norm.NFC.String(width.Fold.String(value))
	value = strings.Join(strings.Fields(value), " ")
	runes := []rune(value)
	var normalized strings.Builder
	for i, r := range runes {
		if r == ' ' && i > 0 && i+1 < len(runes) && isCJK(runes[i-1]) && isCJK(runes[i+1]) {
			continue
		}
		normalized.WriteRune(r)
	}
	value = strings.TrimRight(normalized.String(), "。.!！")
	// A question mark can change the meaning of an unmarked sentence. Only
	// relax it when the end already explicitly marks the sentence as a question.
	stem := strings.TrimSuffix(value, "?")
	for _, ending := range []string{"ですか", "ますか", "でしょうか", "吗", "嗎", "票价多少", "票价是多少", "多少钱", "多少錢"} {
		if strings.HasSuffix(stem, ending) {
			return stem
		}
	}
	return value
}

func isCJK(r rune) bool {
	return unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana)
}
