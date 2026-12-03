package studynotes

import (
	"path/filepath"
	"strings"
)

func trimForeignGloss(title string) string {
	if plain := foreignGloss.ReplaceAllString(title, ""); kanaOnly.MatchString(plain) {
		return plain
	}
	return title
}

// These source forms were checked against the formal catalog and the note's meaning.
func applyReviewedSpelling(doc *Document) {
	if doc.Kind == "word" {
		var target, reading string
		switch {
		case doc.Title == "反応" && doc.Reading == "はんの":
			doc.Reading = "はんのう"
		case doc.Title == "片づける" && doc.Reading == "かたづける":
			target, reading = "片付ける", "かたづける"
		case doc.Title == "お喋り" && (doc.Reading == "" || doc.Reading == "おしゃべり"):
			target, reading = "おしゃべり", "おしゃべり"
		case doc.Title == "黄色" && doc.Reading == "きいろい" && doc.POS == "形容词":
			target, reading = "黄色い", "きいろい"
		case doc.Title == "けれども" && doc.Reading == "けれども":
			target, reading, doc.POS = "けれど", "けれど", "连词"
		case doc.Title == "かく" && doc.Reading == "かく":
			target, reading = "描く", "えがく"
		case doc.Title == "こめる" && doc.Reading == "こめる":
			target, reading = "込める", "こめる"
		case doc.Title == "とる" && doc.Reading == "とる":
			target, reading = "取る", "とる"
		case doc.Title == "なくす" && doc.Reading == "なくす":
			target, reading = "無くす", "なくす"
		case doc.Title == "やり取り":
			target, reading = "やりとり", "やりとり"
		case doc.Title == "アドバイス" && doc.Reading == "あどばいす":
			doc.POS = "动词"
		case doc.Title == "マッサージ" && doc.Reading == "まっさーじ":
			doc.POS = "动词"
		case doc.Title == "同事":
			target, reading = "同僚", "どうりょう"
		case doc.Title == "臨機応変":
			doc.Reading, doc.POS = "りんきおうへん", "形容词"
		case doc.Title == "タバコ":
			target, reading = "たばこ", "たばこ"
		case doc.Title == "ノート" && doc.Reading == "のーと":
			doc.POS = "动词"
		case doc.Title == "いなか":
			target, reading = "田舎", "いなか"
		case doc.Title == "カラス":
			target, reading = "からす", "からす"
		case doc.Title == "向日葵":
			target, reading = "ひまわり", "ひまわり"
		case doc.Title == "狼" && doc.Reading == "おおかみ":
			target, reading = "おおかみ", "おおかみ"
		case doc.Title == "お湯":
			target, reading = "湯", "ゆ"
		case doc.Title == "人参" && doc.Reading == "にんじん":
			target, reading = "にんじん", "にんじん"
		case doc.Title == "醤油" && doc.Reading == "しょうゆ":
			target, reading = "しょうゆ", "しょうゆ"
		case doc.Title == "鮪":
			target, reading = "まぐろ", "まぐろ"
		case doc.Title == "結構":
			doc.Reading = "けっこう"
		case doc.Title == "御神籤":
			target, reading = "おみくじ", "おみくじ"
		case doc.Title == "お節":
			target, reading = "おせち", "おせち"
		case doc.Title == "御田":
			target, reading = "おでん", "おでん"
		case doc.Title == "賄い":
			doc.Reading = "まかない"
		case doc.Title == "寒さ":
			doc.Reading = "さむさ"
		case doc.Title == "二日酔い":
			doc.Reading = "ふつかよい"
		case doc.Title == "呼び捨て":
			doc.Reading = "よびすて"
		case doc.Title == "貧窮":
			doc.Reading = "ひんきゅう"
		case doc.Title == "胸毛":
			doc.Reading = "むなげ"
		case doc.Title == "お化け屋敷":
			doc.Reading = "おばけやしき"
		}
		if target != "" {
			doc.Aliases = append(doc.Aliases, doc.Title)
			doc.Title, doc.Reading = target, reading
		}
		return
	}
	var variant string
	switch filepath.Base(doc.Path) {
	case "〜ところです.md":
		variant = "〜ところだ"
	case "〜ければ〜ほど.md":
		variant = "〜ば〜ほど"
	case "动词简体加べき.md", "动词简体加べき.md":
		variant = "〜べき"
	case "连用形加たい.md":
		variant = "〜たい"
	case "连用形加たがる.md", "连用形加たがる.md":
		variant = "〜たがる"
	case "い形容词加さ.md":
		variant = "〜さ"
	case "〜ず与〜ずに.md":
		variant = "〜ずに"
	case "〜なしで.md":
		variant = "〜なしに(は)"
	}
	if variant != "" {
		doc.Aliases = append(doc.Aliases, variant)
	}
}

func grammarHeading(value string) string {
	base, _, found := strings.Cut(normalizedTitle(value), "(")
	if found {
		return strings.TrimSpace(base)
	}
	return value
}
