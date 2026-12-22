package studyplan

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"time"

	"japanese-learning-app/internal/httputil"
	"japanese-learning-app/internal/module/user"
)

type CheckInDay struct {
	Date           string `json:"date"`
	CheckedIn      bool   `json:"checked_in"`
	CompletedCount int    `json:"completed_count"`
}

type MonthlyCheckIns struct {
	Month         string       `json:"month"`
	Timezone      string       `json:"timezone"`
	Today         string       `json:"today"`
	CheckedInDays int          `json:"checked_in_days"`
	Days          []CheckInDay `json:"days"`
}

func (h *Handler) checkIns(w http.ResponseWriter, r *http.Request) {
	uid, ok := user.UserIDFromContext(r.Context())
	if !ok {
		httputil.WriteError(w, 401, "ERR_UNAUTHORIZED", "请先登录", "")
		return
	}
	month := r.URL.Query().Get("month")
	if month != "" {
		parsed, err := time.Parse("2006-01", month)
		if err != nil || parsed.Year() < 1 || parsed.Format("2006-01") != month {
			httputil.WriteError(w, 400, "ERR_BAD_REQUEST", "月份格式须为 YYYY-MM", "")
			return
		}
	}
	result, err := h.readCheckIns(r.Context(), uid, month)
	if err != nil {
		h.fail(w, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	httputil.WriteJSON(w, 200, httputil.APIResponse{Data: result})
}

func (h *Handler) readCheckIns(ctx context.Context, uid int64, month string) (MonthlyCheckIns, error) {
	zone := "Asia/Shanghai"
	var savedZone sql.NullString
	err := h.db.QueryRowContext(ctx, `SELECT plan_json::jsonb->>'timezone' FROM study_plans WHERE user_id=$1`, uid).Scan(&savedZone)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return MonthlyCheckIns{}, fmt.Errorf("read check-in timezone: %w", err)
	}
	if savedZone.Valid && savedZone.String != "" {
		zone = savedZone.String
	}
	location, err := time.LoadLocation(zone)
	if err != nil {
		return MonthlyCheckIns{}, fmt.Errorf("load check-in timezone: %w", err)
	}
	now := h.now().In(location)
	if month == "" {
		month = now.Format("2006-01")
	}
	start, err := time.ParseInLocation("2006-01", month, location)
	if err != nil {
		return MonthlyCheckIns{}, fmt.Errorf("parse check-in month: %w", err)
	}
	end := start.AddDate(0, 1, 0)
	result := MonthlyCheckIns{Month: month, Timezone: zone, Today: now.Format("2006-01-02"), Days: make([]CheckInDay, 0, 31)}

	// Actual practice histories retain the date of learning; updated_at can also
	// change on a bookmark or preference update and must not create a check-in.
	// Count a word/grammar point once per day even if it was practiced repeatedly.
	rows, err := h.db.QueryContext(ctx, practiceSQL+`
		UNION ALL
		SELECT c.study_date, 'task:' || c.slot_id || ':' || c.task_id
		FROM study_plan_task_completions c LEFT JOIN study_plans p ON p.user_id=c.user_id
		LEFT JOIN study_plan_task_states s ON s.user_id=c.user_id AND s.plan_id=p.plan_id
			AND s.study_date=c.study_date AND s.slot_id=c.slot_id AND s.task_id=c.task_id
		WHERE c.user_id=$1 AND c.study_date >= ($2 AT TIME ZONE $4)::date
			AND c.study_date < ($3 AT TIME ZONE $4)::date
			AND COALESCE(s.reason,'manual')='manual'
	)
	SELECT study_date::text, count(*) FROM practice WHERE study_date <= $5::date
	GROUP BY study_date ORDER BY study_date`, uid, start.UTC(), end.UTC(), zone, result.Today)
	if err != nil {
		return MonthlyCheckIns{}, fmt.Errorf("read monthly check-ins: %w", err)
	}
	defer rows.Close()
	counts := make(map[string]int)
	for rows.Next() {
		var date string
		var count int
		if err := rows.Scan(&date, &count); err != nil {
			return MonthlyCheckIns{}, fmt.Errorf("scan monthly check-in: %w", err)
		}
		counts[date] = count
	}
	if err := rows.Err(); err != nil {
		return MonthlyCheckIns{}, fmt.Errorf("iterate monthly check-ins: %w", err)
	}
	for date := start; date.Before(end); date = date.AddDate(0, 0, 1) {
		key := date.Format("2006-01-02")
		count := counts[key]
		result.Days = append(result.Days, CheckInDay{Date: key, CheckedIn: count > 0, CompletedCount: count})
		if count > 0 {
			result.CheckedInDays++
		}
	}
	return result, nil
}

// PracticeDates excludes manual calendar marks. A submitted extra exercise is
// a practice day even when its result is excluded from the formal denominator.
const practiceSQL = `WITH practice AS (
		SELECT DISTINCT (practiced_at AT TIME ZONE $4)::date AS study_date, kind || ':' || item_id AS item
		FROM practice_events WHERE user_id=$1 AND practiced_at >= $2 AND practiced_at < $3
		UNION ALL` + otherPracticeSQL

const otherPracticeSQL = `
		SELECT (practiced_at AT TIME ZONE $4)::date, 'speaking:' || id FROM speaking_records
		WHERE user_id=$1 AND practiced_at >= $2 AND practiced_at < $3
		UNION ALL
		SELECT (practiced_at AT TIME ZONE $4)::date, 'writing:' || id FROM writing_records
		WHERE user_id=$1 AND practiced_at >= $2 AND practiced_at < $3
		UNION ALL
		SELECT (practiced_at AT TIME ZONE $4)::date, 'translation:' || id FROM translation_records
		WHERE user_id=$1 AND practiced_at >= $2 AND practiced_at < $3
		UNION ALL
		SELECT (created_at AT TIME ZONE $4)::date, 'listening:' || id FROM listening_attempts
		WHERE user_id=$1 AND phase='retest' AND created_at >= $2 AND created_at < $3
 UNION ALL
 SELECT day,'study:'||item FROM study_attempts
 WHERE user_id=$1 AND day>=($2 AT TIME ZONE $4)::date AND day<($3 AT TIME ZONE $4)::date
 AND result->>'Result'<>'观察'`

// Seek past a whole local day with each index lookup. Thirty days with
// activity may span years. Other modules can displace, but never require
// more than, these thirty most recent distinct word and grammar days.
// Check the epoch after LIMIT in the recursive arm. On newly imported data
// two range bounds can lead the planner to repeatedly sort a bitmap scan.
const recentPracticeSQL = `WITH RECURSIVE recent(day, n) AS (
    (SELECT (practiced_at AT TIME ZONE $4)::date, 1 FROM practice_events
     WHERE user_id=$1 AND practiced_at >= $2 AND practiced_at < $3
     ORDER BY practiced_at DESC LIMIT 1)
    UNION ALL
    SELECT prev.day, recent.n+1 FROM recent
    CROSS JOIN LATERAL (
        SELECT practiced_at, (practiced_at AT TIME ZONE $4)::date AS day FROM practice_events
        WHERE user_id=$1
          AND practiced_at < (recent.day::timestamp AT TIME ZONE $4)
          AND (practiced_at AT TIME ZONE $4)::date < recent.day
        ORDER BY practiced_at DESC LIMIT 1
    ) prev WHERE recent.n < 30 AND prev.practiced_at >= $2
), practice AS (
    SELECT day AS study_date, '' AS item FROM recent
    UNION ALL` + otherPracticeSQL + `)
SELECT DISTINCT study_date::text FROM practice ORDER BY 1 DESC LIMIT 30`

func PracticeDates(ctx context.Context, tx *sql.Tx, uid int64, now time.Time) ([]string, error) {
	end := time.Date(now.Year(), now.Month(), now.Day()+1, 0, 0, 0, 0, now.Location())
	rows, err := tx.QueryContext(ctx, recentPracticeSQL, uid, time.Unix(0, 0), end, now.Location().String())
	if err != nil {
		return nil, fmt.Errorf("read practice dates: %w", err)
	}
	defer rows.Close()
	days := []string{}
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			return nil, fmt.Errorf("scan date: %w", err)
		}
		days = append(days, d)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate dates: %w", err)
	}
	return days, nil
}
