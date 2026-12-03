package postgres

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"japanese-learning-app/internal/module/studynotes"
)

func TestJapaneseStudySyncPreservesExistingContent(t *testing.T) {
	db := newMigratedPostgresTestDB(t)
	ctx := context.Background()
	run := func(query string, args ...any) {
		t.Helper()
		if _, err := db.ExecContext(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	one := func(query string, args ...any) int64 {
		t.Helper()
		var id int64
		if err := db.QueryRowContext(ctx, query, args...).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	wordID := one(`INSERT INTO words(kanji_form,reading,part_of_speech,meaning,jlpt_level)
		VALUES('決める','きめる','一段動詞','决定','N4') RETURNING id`)
	autoID := one(`INSERT INTO words(kanji_form,reading,part_of_speech,meaning,jlpt_level)
		VALUES('決まる','きまる','五段動詞','定下来','N4') RETURNING id`)
	originalID := one(`INSERT INTO word_examples(word_id,position,japanese,chinese)
		VALUES($1,0,'予定を決めた。','定下了日程。') RETURNING id`, wordID)
	userID := one(`INSERT INTO users(email,name,password_hash) VALUES('vault-test@example.test','Vault','') RETURNING id`)
	run(`INSERT INTO word_records(user_id,word_id,next_review_at) VALUES($1,$2,now())`, userID, wordID)
	grammarID := one(`INSERT INTO grammar_points(name,meaning,jlpt_level) VALUES('〜とおりに','按照','N4') RETURNING id`)
	originalGrammarID := one(`INSERT INTO grammar_examples(grammar_point_id,position,japanese,chinese)
		VALUES($1,0,'説明書のとおりにします。','按说明做。') RETURNING id`, grammarID)

	base := t.TempDir()
	write := func(path, text string) {
		t.Helper()
		dest := filepath.Join(base, path)
		if err := os.MkdirAll(filepath.Dir(dest), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(dest, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	const wordPath = "单词/动词/決める.md"
	const grammarPath = "语法/句型/とおりに.md"
	const note = "きめる\n#动 #二类\n\n## 活用\n| 活用 | 形式 |\n|---|---|\n| 使役被动形 | 決めさせられる |\n\n## 例句\n- 予定を決めた。／定好了计划。\n- 行き先を決めました。／决定好要去哪儿了。\n"
	write(wordPath, note)
	write(grammarPath, "# 〜とおりに／〜どおりに\n\n## 易错点\n动词后使用清音。\n\n## 例句\n- 説明書のとおりにします。／按说明做。\n- 予定どおりに着いた。／按计划到达。\n")
	write("单词/名词/不存在.md", "不存在\n")
	write("单词/动词/用法与辨析/自他动词对照.md", "| 含义 | 自动词 | 他动词 | 例句 |\n| 决定 | 決まる（きまる） | 決める（きめる） | 予定が決まる / 予定を決める |\n")

	study := studynotes.NewStore(db)
	dry, err := study.SyncVault(ctx, base, true)
	if err != nil || dry.Added != 2 || len(dry.Review) != 1 || one(`SELECT count(*) FROM japanese_study_notes`) != 0 {
		t.Fatalf("dry run = %#v, %v", dry, err)
	}
	first, err := study.SyncVault(ctx, base, false)
	if err != nil || first.Added != 2 || len(first.Review) != 1 {
		t.Fatalf("initial sync = %#v, %v", first, err)
	}
	retry, err := study.SyncVault(ctx, base, false)
	if err != nil || retry.Unchanged != 2 || retry.Added != 0 {
		t.Fatalf("repeated sync = %#v, %v", retry, err)
	}
	if got := one(`SELECT count(*) FROM words`); got != 2 {
		t.Fatalf("words = %d", got)
	}
	if got := one(`SELECT count(*) FROM grammar_points`); got != 1 {
		t.Fatalf("grammar = %d", got)
	}
	if actual := one(`SELECT id FROM word_examples WHERE word_id=$1`, wordID); actual != originalID {
		t.Fatal("original word example changed")
	}
	if actual := one(`SELECT id FROM grammar_examples WHERE grammar_point_id=$1`, grammarID); actual != originalGrammarID {
		t.Fatal("original grammar example changed")
	}
	if got := one(`SELECT count(*) FROM word_records WHERE word_id=$1`, wordID); got != 1 {
		t.Fatal("existing review record changed")
	}

	detail, err := study.Detail(ctx, "word", wordID, "")
	if err != nil || len(detail.Examples) != 1 || len(detail.Examples[0].Furigana) == 0 || len(detail.Translations[originalID]) != 1 ||
		len(detail.Related) != 1 || detail.Related[0].ID != autoID {
		t.Fatalf("word detail = %#v, %v", detail, err)
	}
	mux := http.NewServeMux()
	studynotes.RegisterRoutes(mux, study, "")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/japanese-study/grammar/"+strconv.FormatInt(grammarID, 10), nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "清音") || !strings.Contains(rec.Body.String(), "〜どおりに") {
		t.Fatalf("grammar detail: %d %s", rec.Code, rec.Body.String())
	}
	words := newPostgresWordStoreForDB(db)
	hits, err := words.Search(ctx, "決めさせられる", 10)
	if err != nil || len(hits) != 1 || hits[0].ID != wordID {
		t.Fatalf("word body search = %#v, %v", hits, err)
	}
	grammar := newPostgresGrammarStoreForDB(db)
	points, err := grammar.SearchCandidates("清音", 10)
	if err != nil || len(points) != 1 || points[0].ID != grammarID {
		t.Fatalf("grammar body search = %#v, %v", points, err)
	}
	renamed := "单词/动词/移動/決める.md"
	write(renamed, note)
	if err := os.Remove(filepath.Join(base, wordPath)); err != nil {
		t.Fatal(err)
	}
	move, err := study.SyncVault(ctx, base, false)
	if err != nil || move.Updated != 1 || move.Added != 0 || move.Archived != 0 {
		t.Fatalf("rename sync = %#v, %v", move, err)
	}
	if err := os.Remove(filepath.Join(base, renamed)); err != nil {
		t.Fatal(err)
	}
	removed, err := study.SyncVault(ctx, base, false)
	if err != nil || removed.Archived != 1 || one(`SELECT count(*) FROM word_examples WHERE id=$1`, originalID) != 1 {
		t.Fatalf("archive sync = %#v, %v", removed, err)
	}
}
