package studyplan

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/module/user"
	"japanese-learning-app/internal/testdb"
)

func TestMonthlyCheckInsHTTP(t *testing.T) {
	db := testdb.Open(t, (postgres.Adapter{}).RunMigrations)
	for _, statement := range []string{
		`INSERT INTO users(id,email,password_hash,streak_days) VALUES(1,'calendar@example.test','test',20),(2,'other-calendar@example.test','test',20)`,
		`INSERT INTO study_plans(user_id,plan_json,calendar_token) VALUES(1,'{"timezone":"Asia/Tokyo"}','check-ins')`,
		`INSERT INTO study_plan_task_completions(user_id,study_date,slot_id,task_id) VALUES(1,'2028-02-03','night','reading'),(1,'2028-03-02','night','reading')`,
		`INSERT INTO words(id,kanji_form,reading,meaning,part_of_speech,jlpt_level) VALUES(1,'猫','ねこ','猫','名词','N5'),(2,'犬','いぬ','狗','名词','N5')`,
		`INSERT INTO word_records(user_id,word_id,review_history_json,updated_at) VALUES
		 (1,1,'[{"reviewed_at":"2028-01-31T14:59:59Z"},{"reviewed_at":"2028-01-31T15:00:00Z"},{"reviewed_at":"2028-02-01T15:00:00Z"},{"reviewed_at":"2028-02-01T16:00:00Z"},{"reviewed_at":"2028-02-29T15:00:00Z"}]','2028-02-10'),
		 (1,2,'[]','2028-02-10'),(2,1,'[{"reviewed_at":"2028-02-05T00:00:00Z"}]','2028-02-05')`,
		`INSERT INTO grammar_points(id,name,meaning,jlpt_level) VALUES(1,'はずだ','表示推测','N3')`,
		`INSERT INTO grammar_records(user_id,grammar_point_id,quiz_history_json) VALUES(1,1,'[{"attempted_at":"2028-02-04T00:00:00Z"},{"attempted_at":"2028-02-04T01:00:00Z"}]')`,
		`INSERT INTO writing_records(user_id,type,question,user_answer,practiced_at) VALUES(1,'sentence','练习','今日は晴れです。','2028-02-06T00:00:00Z')`,
		`INSERT INTO speaking_materials(id,type,title,text,jlpt_level) VALUES(1,'free','练习','今日は晴れです。','N5')`,
		`INSERT INTO speaking_records(user_id,type,material_id,practiced_at) VALUES(1,'free',1,'2028-02-07T00:00:00Z')`,
		`INSERT INTO translation_sources(id,title,source_type,raw_content) VALUES(1,'日历练习','manual','晴れです。')`,
		`INSERT INTO translation_sentences(id,source_id,source_text,direction,reference_translation,position) VALUES(1,1,'晴れです。','jp2cn','晴天。',0)`,
		`INSERT INTO translation_records(user_id,sentence_id,user_translation,source_text_snapshot,direction_snapshot,position_snapshot,practiced_at) VALUES(1,1,'晴天。','晴れです。','jp2cn',0,'2028-02-08T00:00:00Z')`,
		`INSERT INTO lessons(id,title,jlpt_level) VALUES(1,'听力练习','N5')`,
		`INSERT INTO listening_attempts(user_id,lesson_id,cycle,phase,assisted,idempotency_key,request_hash,result_json,created_at) VALUES
		 (1,1,1,'blind',false,'calendar-blind','test','{}','2028-02-09T00:00:00Z'),
		 (1,1,1,'retest',false,'calendar-retest','test','{}','2028-02-10T00:00:00Z')`,
		`INSERT INTO study_plan_task_states(user_id,plan_id,study_date,slot_id,task_id,completed,revision,occurred_at,reason)
		 SELECT 1,plan_id,'2028-02-11','night','reading',true,1,'2028-02-11','manual' FROM study_plans WHERE user_id=1`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	h := NewHandler(db)
	h.now = func() time.Time { return time.Date(2028, 2, 29, 15, 30, 0, 0, time.UTC) }
	protected, public := http.NewServeMux(), http.NewServeMux()
	h.RegisterRoutes(protected, public)
	mux := user.AuthMiddleware("check-ins-test", protected)
	request := func(path string, uid int64) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest("GET", path, nil)
		if uid > 0 {
			token, _, err := user.SignToken(uid, "check-ins-test", time.Hour)
			if err != nil {
				t.Fatal(err)
			}
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		return rec
	}
	for _, tc := range []struct {
		name, query string
		uid         int64
		code        int
		month, zone string
		days, count int
	}{
		{"leap month", "?month=2028-02", 1, 200, "2028-02", "Asia/Tokyo", 29, 8},
		{"default plan timezone", "", 1, 200, "2028-03", "Asia/Tokyo", 31, 1},
		{"no plan fallback timezone", "", 2, 200, "2028-02", "Asia/Shanghai", 29, 1},
		{"future month", "?month=2028-04", 1, 200, "2028-04", "Asia/Tokyo", 30, 0},
		{"year boundary", "?month=2027-12", 1, 200, "2027-12", "Asia/Tokyo", 31, 0},
		{"unauthenticated", "?month=2028-02", 0, 401, "", "", 0, 0},
		{"invalid month", "?month=2028-13", 1, 400, "", "", 0, 0},
		{"non padded month", "?month=2028-2", 1, 400, "", "", 0, 0},
		{"full date", "?month=2028-02-01", 1, 400, "", "", 0, 0},
		{"zero year", "?month=0000-01", 1, 400, "", "", 0, 0},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := request("/api/v1/study-plan/check-ins"+tc.query, tc.uid)
			if rec.Code != tc.code {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tc.code, rec.Body.String())
			}
			if tc.code != 200 {
				return
			}
			var payload struct {
				Data MonthlyCheckIns `json:"data"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
			got := payload.Data
			if got.Month != tc.month || got.Timezone != tc.zone || len(got.Days) != tc.days || got.CheckedInDays != tc.count {
				t.Fatalf("calendar = %+v, want month %s zone %s days %d count %d", got, tc.month, tc.zone, tc.days, tc.count)
			}
			if rec.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("calendar must not be cached across users or check-ins")
			}
			if tc.name == "leap month" {
				for day, expected := range map[int]int{1: 1, 2: 1, 3: 1, 4: 1, 5: 0, 6: 1, 7: 1, 8: 1, 9: 0, 10: 1, 11: 0, 29: 0} {
					if got.Days[day-1].CompletedCount != expected || got.Days[day-1].CheckedIn != (expected > 0) {
						t.Errorf("day %d = %+v, want completed count %d", day, got.Days[day-1], expected)
					}
				}
			}
			if tc.name == "default plan timezone" && (got.Today != "2028-03-01" || got.Days[1].CheckedIn) {
				t.Fatalf("timezone today/future data incorrect: %+v", got)
			}
		})
	}
	if _, err := db.Exec(`DELETE FROM study_plan_task_completions WHERE user_id=1 AND study_date='2028-02-03'`); err != nil {
		t.Fatal(err)
	}
	rec := request("/api/v1/study-plan/check-ins?month=2028-02", 1)
	var payload struct {
		Data MonthlyCheckIns `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
		t.Fatal(err)
	}
	if rec.Code != 200 || payload.Data.Days[2].CheckedIn || payload.Data.CheckedInDays != 7 {
		t.Fatalf("manual undo retained check-in: %d %s", rec.Code, rec.Body.String())
	}
}
