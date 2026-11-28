package postgres

import (
	"context"
	"errors"
	"testing"

	"japanese-learning-app/internal/module/lesson"
	"japanese-learning-app/internal/testdb"
)

func TestCreateVideoShadowingLesson(t *testing.T) {
	db := testdb.Open(t, (Adapter{}).RunMigrations)
	ctx := context.Background()
	var videoID, audioID int64
	err := db.QueryRow(`INSERT INTO video_objects (bucket,object_key,kind,visibility,content_sha256,size_bytes,mime_type)
		VALUES ('media','sample.mp4','lesson_shadowing','public','hash',2,'video/mp4') RETURNING id`).Scan(&videoID)
	if err != nil {
		t.Fatal(err)
	}
	err = db.QueryRow(`INSERT INTO audio_objects (bucket,object_key,kind,visibility,content_sha256,size_bytes,mime_type)
		VALUES ('media','sample.wav','lesson_shadowing','public','hash',2,'audio/wav') RETURNING id`).Scan(&audioID)
	if err != nil {
		t.Fatal(err)
	}
	item := lesson.Lesson{
		LessonSummary: lesson.LessonSummary{
			Title: "影子跟读", JLPTLevel: lesson.LevelN5,
			ShadowingConfig: map[string]any{"media_type": "video", "media_url": "/api/v1/videos/1/stream"},
		},
		Sentences: []lesson.Sentence{
			{Index: 0, Chinese: "学习。", Tokens: []lesson.FuriganaToken{{Surface: "勉強", Reading: "べんきょう"}}, StartMS: 250, EndMS: 1000},
			{Index: 1, Chinese: "阅读。", Tokens: []lesson.FuriganaToken{{Surface: "読む", Reading: "よむ"}}, StartMS: 1250, EndMS: 2000},
		},
	}
	id, err := CreateVideoShadowingLesson(ctx, db, item, videoID, audioID)
	if err != nil {
		t.Fatal(err)
	}
	item.Sentences[0].Chinese = "不应覆盖。"
	if _, err := CreateVideoShadowingLesson(ctx, db, item, videoID, audioID); !errors.Is(err, ErrShadowingLessonExists) {
		t.Fatalf("duplicate title error = %v", err)
	}
	got, err := NewLessonStore(db).GetDetail(id)
	if err != nil {
		t.Fatal(err)
	}
	if !got.ShadowingEnabled || got.ShadowingVersion != 1 || got.AudioURL == "" || got.VideoURL == "" || len(got.Sentences) != 2 ||
		got.Sentences[0].Chinese != "学习。" || got.Sentences[1].StartMS != 1250 {
		t.Fatalf("lesson = %+v", got)
	}

	item.Title = "无效课文"
	item.Sentences[1].Index = 0
	if _, err := CreateVideoShadowingLesson(ctx, db, item, videoID, audioID); err == nil {
		t.Fatal("duplicate sentence position should fail")
	}
	var count int
	if err := db.QueryRow(`SELECT COUNT(*) FROM lessons WHERE title = '无效课文'`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("failed lesson count = %d, err = %v", count, err)
	}
}
