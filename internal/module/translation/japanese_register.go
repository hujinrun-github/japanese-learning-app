package translation

import (
	"log/slog"
	"strings"
	"sync"

	"github.com/ikawaha/kagome-dict/ipa"
	"github.com/ikawaha/kagome/v2/tokenizer"
)

var registerTokenizer = sync.OnceValue(func() *tokenizer.Tokenizer {
	t, err := tokenizer.New(ipa.Dict(), tokenizer.OmitBosEos())
	if err != nil {
		slog.Error("translation: initialize Japanese register tokenizer", "err", err)
		return nil
	}
	return t
})

type japaneseEnding struct {
	context   string
	predicate string
	past      bool
	negative  bool
}

func sameJapaneseRegisterVariant(reference, answer string) bool {
	referencePolite, answerPolite := hasPoliteEnding(reference), hasPoliteEnding(answer)
	if referencePolite == answerPolite {
		return false
	}
	t := registerTokenizer()
	if t == nil {
		return false
	}
	expected, ok := japaneseStatementEnding(t, reference)
	submitted, matched := japaneseStatementEnding(t, answer)
	return ok && matched && expected == submitted
}

func hasPoliteEnding(text string) bool {
	return strings.HasSuffix(text, "です") || strings.HasSuffix(text, "でした") ||
		strings.HasSuffix(text, "ます") || strings.HasSuffix(text, "ました") || strings.HasSuffix(text, "ません")
}

// Match only the final predicate. Keep the preceding text, tense and negation
// so that e.g. 読んだ and 読みました agree, but 読みます and 読みません do not.
func japaneseStatementEnding(t *tokenizer.Tokenizer, text string) (japaneseEnding, bool) {
	tokens := t.Tokenize(text)
	for i := len(tokens) - 1; i >= 0; i-- {
		token := tokens[i]
		pos := token.POS()
		if len(pos) == 0 {
			break
		}
		boundary := token.Position + len(token.Surface)
		suffix := text[boundary:]
		switch suffix {
		case "だ", "です", "だった", "でした":
			if canEndWithCopula(tokens, i, pos[0]) {
				return japaneseEnding{
					context: text[:boundary], predicate: "名詞", past: suffix == "だった" || suffix == "でした",
				}, true
			}
		}
		switch pos[0] {
		case "助動詞":
			continue
		case "形容詞":
			form, _ := token.InflectionalForm()
			ending := strings.TrimSuffix(suffix, "です")
			key := japaneseEnding{context: text[:boundary] + ending, predicate: "形容詞"}
			switch ending {
			case "":
				return key, form == "基本形"
			case "た":
				return key, form == "連用タ接続"
			case "ない", "なかった":
				return key, form == "連用テ接続"
			}
		case "動詞":
			base, ok := token.BaseForm()
			if !ok {
				break
			}
			switch base {
			case "要す", "愛す":
				// The dictionary can select the shorter lemma for 要し or 愛し.
				base += "る"
			}
			form, _ := token.InflectionalForm()
			ending := japaneseEnding{context: text[:token.Position], predicate: base}
			switch suffix {
			case "":
				return ending, form == "基本形"
			case "ます":
				return ending, form == "連用形"
			case "ました":
				ending.past = true
				return ending, form == "連用形"
			case "た", "だ":
				ending.past = true
				inflection, _ := token.InflectionalType()
				voiced := inflection == "五段・マ行" || inflection == "五段・ナ行" || inflection == "五段・バ行"
				return ending, (form == "連用形" || form == "連用タ接続") && voiced == (suffix == "だ")
			case "ない", "ないです":
				ending.negative = true
				return ending, form == "未然形"
			case "なかった", "なかったです":
				ending.past, ending.negative = true, true
				return ending, form == "未然形"
			case "ません", "ませんでした":
				ending.past, ending.negative = suffix == "ませんでした", true
				return ending, form == "連用形"
			}
		}
		break
	}
	return japaneseEnding{}, false
}

func canEndWithCopula(tokens []tokenizer.Token, i int, partOfSpeech string) bool {
	switch partOfSpeech {
	case "名詞":
		return true
	case "助詞":
		return tokens[i].Surface == "ほど" || tokens[i].Surface == "だけ"
	case "助動詞":
		return tokens[i].Surface == "べき"
	case "副詞":
		return tokens[i].Surface == "今ひとつ"
	case "動詞":
		// A noun such as 励まし can be tagged as a verb. The attributive
		// modifier supports the nominal reading in 大きな励まし.
		if i > 0 {
			previous := tokens[i-1].POS()
			form, _ := tokens[i].InflectionalForm()
			return len(previous) > 0 && previous[0] == "連体詞" && form == "連用形"
		}
	}
	return false
}
