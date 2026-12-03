package translation

import (
	"regexp"
	"strconv"
)

var (
	japaneseHobby = regexp.MustCompile(`^(私の)?趣味は(.+)こと(?:です|だ)$`)
	chineseHobby  = regexp.MustCompile(`^(我的)?(?:爱好|兴趣)是(.+)$`)

	japaneseWakeUp = regexp.MustCompile(`^毎朝[、,]?([0-9一二三四五六七八九十]+)時(半)?に起き(?:ます|る)$`)
	chineseWakeUp  = regexp.MustCompile(`^(?:每天|每日)(?:早上|早晨|清晨) *(?:, *)?([0-9]{1,2})点(半)?起床$`)
)

func assessChineseHobby(source, reference, answer string) TranslationAssessment {
	prompt := japaneseHobby.FindStringSubmatch(source)
	expected := chineseHobby.FindStringSubmatch(reference)
	submitted := chineseHobby.FindStringSubmatch(answer)
	if prompt == nil || expected == nil || submitted == nil ||
		(prompt[1] == "" && expected[1] != submitted[1]) {
		return TranslationAssessment{}
	}

	expectedActivity := chineseHobbyActivity(expected[2])
	if expectedActivity != "" && expectedActivity != prompt[2] {
		return TranslationAssessment{}
	}

	// This sentence frame permits changing how "hobby" is phrased while
	// keeping an unchanged activity intact, even outside the activity list.
	if expected[2] == submitted[2] {
		return TranslationAssessment{Result: AssessmentEquivalent}
	}

	// For different activities, verify the reference against the source before
	// using a closed list of complete phrases to compare the answer.
	submittedActivity := chineseHobbyActivity(submitted[2])
	if expectedActivity == "" || submittedActivity == "" {
		return TranslationAssessment{}
	}
	if expectedActivity == submittedActivity {
		return TranslationAssessment{Result: AssessmentEquivalent}
	}
	return TranslationAssessment{Result: AssessmentMeaningChanged, Issue: AssessmentIssueActivity}
}

func chineseHobbyActivity(phrase string) string {
	switch phrase {
	case "听音乐":
		return "音楽を聴く"
	case "看电影", "观看电影":
		return "映画を見る"
	case "读书", "看书", "阅读书籍":
		return "本を読む"
	case "游泳":
		return "泳ぐ"
	case "做饭", "烹饪":
		return "料理をする"
	default:
		return ""
	}
}

func assessChineseWakeUpTime(source, reference, answer string) TranslationAssessment {
	prompt := japaneseWakeUp.FindStringSubmatch(source)
	expected := chineseWakeUp.FindStringSubmatch(reference)
	submitted := chineseWakeUp.FindStringSubmatch(answer)
	if prompt == nil || expected == nil || submitted == nil {
		return TranslationAssessment{}
	}

	sourceHour, err := strconv.Atoi(prompt[1])
	if err != nil {
		var ok bool
		sourceHour, ok = chineseMeasuredInteger(prompt[1])
		if !ok {
			return TranslationAssessment{}
		}
	}
	expectedHour, expectedErr := strconv.Atoi(expected[1])
	submittedHour, submittedErr := strconv.Atoi(submitted[1])
	if expectedErr != nil || submittedErr != nil || sourceHour < 1 || sourceHour > 12 ||
		submittedHour < 1 || submittedHour > 12 || expectedHour != sourceHour || expected[2] != prompt[2] {
		return TranslationAssessment{}
	}
	if submittedHour == expectedHour && submitted[2] == expected[2] {
		return TranslationAssessment{Result: AssessmentEquivalent}
	}
	return TranslationAssessment{Result: AssessmentMeaningChanged, Issue: AssessmentIssueTime}
}
