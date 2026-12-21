package postgres

import (
	"fmt"
	"testing"
	"time"

	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/module/word"
)

func TestWordStoreReturnsDerivedAudioURL(t *testing.T) {
	tests := []struct {
		name   string
		delete bool
		want   func(audioObjectID int64) string
	}{
		{
			name: "active audio object",
			want: func(audioObjectID int64) string {
				return fmt.Sprintf("/api/v1/audio/%d/stream", audioObjectID)
			},
		},
		{
			name:   "soft deleted audio object",
			delete: true,
			want:   func(int64) string { return "" },
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			db := newMigratedPostgresTestDB(t)
			store := newPostgresWordStoreForDB(db)

			wordID, err := store.InsertWord(word.Word{
				KanjiForm: "水", Reading: "みず", Meaning: "水", JLPTLevel: word.LevelN5,
			})
			if err != nil {
				t.Fatalf("InsertWord() error = %v", err)
			}

			var audioObjectID int64
			err = db.QueryRow(`
				INSERT INTO audio_objects (
					bucket, object_key, kind, visibility, content_sha256,
					size_bytes, mime_type, metadata_json, deleted_at
				)
				VALUES ($1, $2, $3, $4, $5, $6, $7, '{}'::jsonb, $8)
				RETURNING id`,
				"japanese-learning-audio",
				"tts/words/mizu.wav",
				"word",
				"public",
				"sha256-mizu",
				int64(1024),
				"audio/wav",
				func() any {
					if tt.delete {
						return time.Date(2026, 6, 18, 8, 0, 0, 0, time.UTC)
					}
					return nil
				}(),
			).Scan(&audioObjectID)
			if err != nil {
				t.Fatalf("insert audio object: %v", err)
			}
			if _, err := db.Exec(`UPDATE words SET audio_object_id = $1 WHERE id = $2`, audioObjectID, wordID); err != nil {
				t.Fatalf("attach audio object: %v", err)
			}

			want := tt.want(audioObjectID)

			got, err := store.GetByID(wordID)
			if err != nil {
				t.Fatalf("GetByID() error = %v", err)
			}
			if got.AudioURL != want {
				t.Fatalf("GetByID() AudioURL = %q, want %q", got.AudioURL, want)
			}

			byLevel, err := store.ListByLevel(word.LevelN5)
			if err != nil {
				t.Fatalf("ListByLevel() error = %v", err)
			}
			if len(byLevel) != 1 || byLevel[0].AudioURL != want {
				t.Fatalf("ListByLevel() words = %+v, want audio URL %q", byLevel, want)
			}

			all, total, err := store.ListAll(word.LevelN5, "水", 0, 20)
			if err != nil {
				t.Fatalf("ListAll() error = %v", err)
			}
			if total != 1 || len(all) != 1 || all[0].AudioURL != want {
				t.Fatalf("ListAll() total/words = %d/%+v, want audio URL %q", total, all, want)
			}
		})
	}
}

func TestWordStoreGetByID(t *testing.T) {
	store := newPostgresWordStoreForTest(t)

	wordID, err := store.InsertWord(word.Word{
		KanjiForm:    "勉強",
		Reading:      "べんきょう",
		PartOfSpeech: "名词",
		Meaning:      "学习",
		JLPTLevel:    word.LevelN5,
		ReadingType:  "2",
		Examples: []word.WordExample{
			{Japanese: "日本語を勉強します。", Chinese: "学习日语。", FuriganaHTML: "にほんごをべんきょうします。"},
		},
	})
	if err != nil {
		t.Fatalf("InsertWord() error = %v", err)
	}

	got, err := store.GetByID(wordID)
	if err != nil {
		t.Fatalf("GetByID() error = %v", err)
	}
	if got == nil {
		t.Fatal("GetByID() returned nil word")
	}
	if got.ID != wordID {
		t.Fatalf("GetByID() ID = %d, want %d", got.ID, wordID)
	}
	if got.ReadingType != "2" {
		t.Fatalf("GetByID() reading type = %q, want %q", got.ReadingType, "2")
	}
	if len(got.Examples) != 1 || got.Examples[0].FuriganaHTML == "" {
		t.Fatalf("GetByID() examples = %+v, want furigana_html preserved", got.Examples)
	}
}

func TestWordStoreListByLevel(t *testing.T) {
	store := newPostgresWordStoreForTest(t)

	_, err := store.InsertWord(word.Word{
		KanjiForm: "水", Reading: "みず", Meaning: "水", JLPTLevel: word.LevelN5,
	})
	if err != nil {
		t.Fatalf("InsertWord(N5) error = %v", err)
	}
	_, err = store.InsertWord(word.Word{
		KanjiForm: "準備", Reading: "じゅんび", Meaning: "准备", JLPTLevel: word.LevelN4,
	})
	if err != nil {
		t.Fatalf("InsertWord(N4) error = %v", err)
	}

	words, err := store.ListByLevel(word.LevelN5)
	if err != nil {
		t.Fatalf("ListByLevel() error = %v", err)
	}
	if len(words) != 1 {
		t.Fatalf("ListByLevel() len = %d, want 1", len(words))
	}
	if words[0].JLPTLevel != word.LevelN5 {
		t.Fatalf("ListByLevel() level = %s, want %s", words[0].JLPTLevel, word.LevelN5)
	}
}

func TestWordStoreUpsertRecordAndListDueRecords(t *testing.T) {
	db := newMigratedPostgresTestDB(t)
	store := newPostgresWordStoreForDB(db)
	userStore := newPostgresUserStoreForDB(db)

	createdUser, err := userStore.CreateUser(user.User{
		Name:  "Word Reviewer",
		Email: "reviewer@example.com",
	}, "hash")
	if err != nil {
		t.Fatalf("CreateUser() error = %v", err)
	}
	wordID, err := store.InsertWord(word.Word{
		KanjiForm: "今日", Reading: "きょう", Meaning: "今天", JLPTLevel: word.LevelN5,
	})
	if err != nil {
		t.Fatalf("InsertWord() error = %v", err)
	}

	err = store.UpsertRecord(word.WordRecord{
		UserID:        createdUser.ID,
		WordID:        wordID,
		MasteryLevel:  2,
		NextReviewAt:  time.Date(2026, 6, 16, 9, 0, 0, 0, time.UTC),
		EaseFactor:    2.6,
		Interval:      3,
		ReviewHistory: nil,
		UpdatedAt:     time.Date(2026, 6, 16, 9, 0, 0, 0, time.UTC),
	})
	if err != nil {
		t.Fatalf("UpsertRecord() error = %v", err)
	}

	record, err := store.GetRecord(createdUser.ID, wordID)
	if err != nil {
		t.Fatalf("GetRecord() error = %v", err)
	}
	if record == nil || record.MasteryLevel != 2 {
		t.Fatalf("GetRecord() record = %+v, want mastery level 2", record)
	}

	dueRecords, err := store.ListDueRecords(createdUser.ID)
	if err != nil {
		t.Fatalf("ListDueRecords() error = %v", err)
	}
	if len(dueRecords) != 1 {
		t.Fatalf("ListDueRecords() len = %d, want 1", len(dueRecords))
	}
}

func TestWordStoreBookmarkWordIsIdempotent(t *testing.T) {
	db := newMigratedPostgresTestDB(t)
	store := newPostgresWordStoreForDB(db)
	userStore := newPostgresUserStoreForDB(db)

	createdUser, err := userStore.CreateUser(user.User{
		Name:  "Bookmark User",
		Email: "bookmark@example.com",
	}, "hash")
	if err != nil {
		t.Fatalf("CreateUser() error = %v", err)
	}
	wordID, err := store.InsertWord(word.Word{
		KanjiForm: "猫", Reading: "ねこ", Meaning: "猫", JLPTLevel: word.LevelN5,
	})
	if err != nil {
		t.Fatalf("InsertWord() error = %v", err)
	}

	if err := store.BookmarkWord(createdUser.ID, wordID); err != nil {
		t.Fatalf("BookmarkWord(first) error = %v", err)
	}
	if err := store.BookmarkWord(createdUser.ID, wordID); err != nil {
		t.Fatalf("BookmarkWord(second) error = %v", err)
	}
}

func TestWordStoreAdminCRUDAndListAllRecords(t *testing.T) {
	db := newMigratedPostgresTestDB(t)
	store := newPostgresWordStoreForDB(db)
	userStore := newPostgresUserStoreForDB(db)

	wordID, err := store.InsertWord(word.Word{
		KanjiForm:    "出発",
		Reading:      "しゅっぱつ",
		PartOfSpeech: "名词",
		Meaning:      "出发",
		JLPTLevel:    word.LevelN4,
		ReadingType:  "1",
		Examples: []word.WordExample{
			{Japanese: "明日出発します。", Chinese: "明天出发。"},
		},
	})
	if err != nil {
		t.Fatalf("InsertWord() error = %v", err)
	}

	items, total, err := store.ListAll(word.LevelN4, "出発", 0, 20)
	if err != nil {
		t.Fatalf("ListAll() error = %v", err)
	}
	if total != 1 || len(items) != 1 {
		t.Fatalf("ListAll() total/len = %d/%d, want 1/1", total, len(items))
	}

	err = store.UpdateWord(word.Word{
		ID:           wordID,
		KanjiForm:    "出発",
		Reading:      "しゅっぱつ",
		PartOfSpeech: "名词",
		Meaning:      "启程",
		JLPTLevel:    word.LevelN4,
		ReadingType:  "3",
		Examples: []word.WordExample{
			{Japanese: "午後に出発します。", Chinese: "下午启程。", FuriganaHTML: "ごごにしゅっぱつします。"},
		},
	})
	if err != nil {
		t.Fatalf("UpdateWord() error = %v", err)
	}

	updated, err := store.GetByID(wordID)
	if err != nil {
		t.Fatalf("GetByID(updated) error = %v", err)
	}
	if updated.Meaning != "启程" || updated.ReadingType != "3" {
		t.Fatalf("GetByID(updated) = %+v, want updated meaning and reading type", updated)
	}

	createdUser, err := userStore.CreateUser(user.User{
		Name:  "Admin Records User",
		Email: "records@example.com",
	}, "hash")
	if err != nil {
		t.Fatalf("CreateUser() error = %v", err)
	}
	if err := store.UpsertRecord(word.WordRecord{
		UserID:       createdUser.ID,
		WordID:       wordID,
		MasteryLevel: 1,
		NextReviewAt: time.Date(2026, 6, 17, 8, 0, 0, 0, time.UTC),
		EaseFactor:   2.5,
		Interval:     1,
		UpdatedAt:    time.Date(2026, 6, 17, 8, 0, 0, 0, time.UTC),
	}); err != nil {
		t.Fatalf("UpsertRecord() error = %v", err)
	}

	records, total, err := store.ListAllRecords(createdUser.ID, 0, 20)
	if err != nil {
		t.Fatalf("ListAllRecords() error = %v", err)
	}
	if total != 1 || len(records) != 1 {
		t.Fatalf("ListAllRecords() total/len = %d/%d, want 1/1", total, len(records))
	}

	if err := store.DeleteWord(wordID); err != nil {
		t.Fatalf("DeleteWord() error = %v", err)
	}
}

// TestWordStoreListByLevelLoadsExamplesInBatch 用真实 PostgreSQL 验证
// scanWords 改成批量加载后，每个词仍然只拿到自己的例句且顺序不变。
// 需要 DATABASE_URL_TEST；本地未配置时按项目惯例跳过。
func TestWordStoreListByLevelLoadsExamplesInBatch(t *testing.T) {
	db := newMigratedPostgresTestDB(t)
	store := newPostgresWordStoreForDB(db)

	tests := []struct {
		kanji    string
		examples []word.WordExample
	}{
		{"水", []word.WordExample{{Japanese: "水を飲む", Chinese: "喝水"}}},
		{
			"山",
			[]word.WordExample{
				{Japanese: "山に登る", Chinese: "爬山"},
				{Japanese: "高い山", Chinese: "高山"},
			},
		},
		{"空", nil},
	}

	for _, tt := range tests {
		wordID, err := store.InsertWord(word.Word{
			KanjiForm: "批量" + tt.kanji, Reading: "よみ", Meaning: "意思", JLPTLevel: word.LevelN5,
		})
		if err != nil {
			t.Fatalf("InsertWord(%s) error = %v", tt.kanji, err)
		}
		for pos, ex := range tt.examples {
			if _, err := db.Exec(
				`INSERT INTO word_examples (word_id, position, japanese, chinese, furigana_html)
				 VALUES ($1, $2, $3, $4, $5)`,
				wordID, pos, ex.Japanese, ex.Chinese, ex.FuriganaHTML,
			); err != nil {
				t.Fatalf("insert example for %s: %v", tt.kanji, err)
			}
		}
	}

	words, err := store.ListByLevel(word.LevelN5)
	if err != nil {
		t.Fatalf("ListByLevel() error = %v", err)
	}
	byKanji := make(map[string][]word.WordExample, len(words))
	for _, w := range words {
		byKanji[w.KanjiForm] = w.Examples
	}

	for _, tt := range tests {
		t.Run(tt.kanji, func(t *testing.T) {
			got := byKanji["批量"+tt.kanji]
			if len(got) != len(tt.examples) {
				t.Fatalf("examples len = %d, want %d (got=%+v)", len(got), len(tt.examples), got)
			}
			for i, want := range tt.examples {
				if got[i].Japanese != want.Japanese || got[i].Chinese != want.Chinese {
					t.Errorf("examples[%d] = %+v, want %+v", i, got[i], want)
				}
			}
		})
	}
}

func TestConcurrentRetryRating(t *testing.T) {
	db := newMigratedPostgresTestDB(t)
	for _, s := range []string{"INSERT INTO users(id,email,password_hash) VALUES(1,'rate@sample.test','test')", "INSERT INTO words(id,kanji_form,reading,meaning,part_of_speech,jlpt_level) VALUES(1,'東口','ひがしぐち','东出口','名词','N5')"} {
		if _, err := db.Exec(s); err != nil {
			t.Fatal(err)
		}
	}
	service := word.NewWordService(newPostgresWordStoreForDB(db))
	result := make(chan error, 4)
	for i := 0; i < 4; i++ {
		go func() { result <- service.SubmitRatingOnce(1, 1, word.RatingEasy, "one-request") }()
	}
	for i := 0; i < 4; i++ {
		if err := <-result; err != nil {
			t.Fatal(err)
		}
	}
	var n int
	if err := db.QueryRow("SELECT jsonb_array_length(review_history_json) FROM word_records WHERE user_id=1 AND word_id=1").Scan(&n); err != nil || n != 1 {
		t.Fatalf("duplicated rating %d %v", n, err)
	}
}
