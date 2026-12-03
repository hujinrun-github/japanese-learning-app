package studynotes

import (
	"reflect"
	"testing"
)

func TestParseVaultNote(t *testing.T) {
	for _, tc := range []struct {
		path, text, kind, title, reading string
		aliases                          []string
		examples                         int
	}{
		{"单词/动词/认知与情感/決める.md", "きめる\n#动 #二类\n\n决定\n\n| 活用形 | 变化 |\n|---|---|\n| て形 | 決めて |\n\n## 例句\n- **予定を決めた。**／定好了计划。\n", "word", "決める", "きめる", nil, 1},
		{"单词/名词/方位/下(した).md", "---\n単語: \"下(した)\"\n---\n# 下(した) - 下面\n", "word", "下", "した", nil, 0},
		{"语法/句型/与/とおりに.md", "---\n级别: [N4]\n---\n# 〜とおりに / 〜どおりに\n\n## 例句集\n- 予定どおりに着いた。／按计划到达。\n- 予定どおりに着いた。／按计划到达。\n", "grammar", "〜とおりに", "", []string{"〜どおりに"}, 1},
	} {
		t.Run(tc.path, func(t *testing.T) {
			got, err := parseNote(tc.path, tc.text)
			if err != nil {
				t.Fatal(err)
			}
			if got.Kind != tc.kind || got.Title != tc.title || got.Reading != tc.reading ||
				!reflect.DeepEqual(got.Aliases, tc.aliases) || len(got.Examples) != tc.examples {
				t.Fatalf("got %#v", got)
			}
		})
	}
}
