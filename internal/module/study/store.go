package study

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"japanese-learning-app/internal/module/studyplan"
	"slices"
	"strings"
	"time"
)

type Command struct {
	Key, Op, ID, Text, Mode, Page, Revision string
	Version                                 int
	Inputs                                  []Input
	Plays                                   []Play
	Prefs                                   Prefs
	Book                                    int
	Mark                                    Bookmark
	Queue                                   []string
}
type conflict string

func (e conflict) Error() string { return string(e) }

func (h *Handler) load(ctx context.Context, tx *sql.Tx, uid int64, lock bool) (State, Catalog, error) {
	return h.readState(ctx, tx, uid, lock, nil)
}

// Project at most eight forms of the requested word in PostgreSQL. Keep the
// revision in the same snapshot as the work, even during a concurrent answer.
const reviewProfileSQL = `WITH profile AS MATERIALIZED (
 SELECT revision,version,state - 'Practice' AS rest,state->'Practice' AS work
 FROM study_profiles WHERE user_id=$1
)
SELECT revision,version, rest || jsonb_build_object('Practice', (
 SELECT jsonb_object_agg(key,work->key) FROM (
   SELECT 'word:' || $2::bigint || ':' || n AS key FROM generate_series(0,7) n
 ) forms WHERE work ? key
)) FROM profile`

func (h *Handler) readState(ctx context.Context, tx *sql.Tx, uid int64, lock bool, reviewID *int64) (State, Catalog, error) {
	s, c := initial(), h.catalog
	var raw []byte
	query := "SELECT revision,version,state FROM study_profiles WHERE user_id=$1"
	args := []any{uid}
	if reviewID != nil {
		query = reviewProfileSQL
		args = append(args, *reviewID)
	}
	if lock {
		if _, err := tx.ExecContext(ctx, "INSERT INTO study_profiles(user_id,revision) VALUES($1,$2) ON CONFLICT DO NOTHING", uid, revision); err != nil {
			return s, c, fmt.Errorf("create profile: %w", err)
		}
		query += " FOR UPDATE"
	}
	var storedRevision string
	var storedVersion int
	err := tx.QueryRowContext(ctx, query, args...).Scan(&storedRevision, &storedVersion, &raw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return s, c, fmt.Errorf("read profile: %w", err)
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &s); err != nil {
			return s, c, fmt.Errorf("read progress: %w", err)
		}
	}
	if storedRevision != "" {
		s.Revision, s.Version = storedRevision, storedVersion
	}
	if s.Revision != revision {
		if err := tx.QueryRowContext(ctx, "SELECT payload FROM study_catalog WHERE revision=$1", s.Revision).Scan(&raw); err != nil {
			return s, c, fmt.Errorf("read archive: %w", err)
		}
		c = Catalog{}
		if err := json.Unmarshal(raw, &c); err != nil {
			return s, c, fmt.Errorf("decode archive: %w", err)
		}
	}
	loc := h.loc
	var zone string
	err = tx.QueryRowContext(ctx, "SELECT coalesce(plan_json::jsonb->>'timezone','') FROM study_plans WHERE user_id=$1", uid).Scan(&zone)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return s, c, fmt.Errorf("read timezone: %w", err)
	}
	if zone != "" {
		loc, err = time.LoadLocation(zone)
		if err != nil {
			return s, c, fmt.Errorf("load timezone: %w", err)
		}
	}
	now := h.now().In(loc)
	day := now.Format(time.DateOnly)
	if reviewID == nil && (!lock || day != s.Prefs.On) {
		dates, err := studyplan.PracticeDates(ctx, tx, uid, now)
		if err != nil {
			return s, c, fmt.Errorf("load practice: %w", err)
		}
		s.Days = dates
		if len(dates) > 0 && dates[0] > s.LastPractice {
			s.LastPractice = dates[0]
		}
	}
	s.roll(day)
	return s, c, nil
}

func (h *Handler) update(ctx context.Context, uid int64, cmd Command) (int, error) {
	if len(cmd.Key) < 6 || len(cmd.Key) > 100 {
		return 0, conflict("缺少请求标识")
	}
	payload, err := json.Marshal(cmd)
	if err != nil {
		return 0, fmt.Errorf("encode event: %w", err)
	}
	digest := fmt.Sprintf("%x", sha256.Sum256(payload))
	tx, err := h.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, fmt.Errorf("begin study: %w", err)
	}
	defer tx.Rollback()
	s, c, err := h.load(ctx, tx, uid, true)
	if err != nil {
		return 0, err
	}
	var prior string
	var version int
	err = tx.QueryRowContext(ctx, "SELECT digest,version FROM study_commands WHERE user_id=$1 AND request_key=$2", uid, cmd.Key).Scan(&prior, &version)
	if err == nil {
		if digest != prior {
			return 0, conflict("同一请求内容已变化")
		}
		return version, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, fmt.Errorf("read receipt: %w", err)
	}
	if cmd.Version != s.Version || cmd.Revision != "" && cmd.Revision != s.Revision {
		return 0, conflict("另一设备已更新，请比对已保存的答案")
	}
	if err := s.apply(ctx, tx, uid, c, cmd); err != nil {
		return 0, fmt.Errorf("apply %s: %w", cmd.Op, err)
	}
	s.Version++
	data, err := json.Marshal(s)
	if err != nil {
		return 0, fmt.Errorf("encode profile: %w", err)
	}
	if _, err := tx.ExecContext(ctx, "UPDATE study_profiles SET version=$2,state=$3 WHERE user_id=$1", uid, s.Version, string(data)); err != nil {
		return 0, fmt.Errorf("save profile: %w", err)
	}
	if _, err := tx.ExecContext(ctx, "INSERT INTO study_commands(user_id,request_key,digest,version,event) VALUES($1,$2,$3,$4,$5)", uid, cmd.Key, digest, s.Version, string(payload)); err != nil {
		return 0, fmt.Errorf("store receipt: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return 0, fmt.Errorf("commit study: %w", err)
	}
	return s.Version, nil
}

func (s *State) apply(ctx context.Context, tx *sql.Tx, uid int64, c Catalog, m Command) error {
	q := c.Items[m.ID]
	for _, p := range m.Plays {
		if p.Rate != 1 && p.Rate != 0.8 || p.Start < 0 || p.End > 120000 {
			return conflict("无效播放区间")
		}
		s.play(c, p)
	}
	switch m.Op {
	case "practice":
		return s.practice(ctx, tx, uid, m)
	case "audio":
	case "prefs":
		p := m.Prefs
		valid := func(x int) bool { return x == 3 || x == 8 || x == 15 }
		if !valid(p.Usual) || !valid(p.Minutes) || p.Goal != 2 && p.Goal != 4 && p.Goal != 6 || p.Theme < 0 || p.Theme > 2 || p.Route < 0 || p.Route > 2 {
			return conflict("无效偏好")
		}
		p.On = s.Day
		s.Prefs = p
		if s.Mode == "today" && s.Current != "" {
			left := p.Minutes - c.Items[s.Current].Cost
			for _, id := range s.Done {
				left -= c.Items[id].Cost
			}
			s.Queue = nil
			for _, id := range s.plan(c).List {
				if id != s.Current && !slices.Contains(s.Done, id) && left >= c.Items[id].Cost {
					s.Queue = append(s.Queue, id)
					left -= c.Items[id].Cost
				}
			}
		}
	case "bookmark":
		if m.Book < 0 || m.Book >= len(c.Books) || m.Mark.Sentence < 0 || m.Mark.Sentence >= len(c.Books[m.Book].R) {
			return conflict("无效书签")
		}
		s.Books[m.Book] = m.Mark
	case "note":
		if len(m.ID) > 64 || strings.ContainsAny(m.ID, "/?#&") {
			return conflict("无效出处")
		}
		if strings.TrimSpace(m.Text) == "" {
			return conflict("请填写笔记")
		}
		s.Notes[m.ID] = m.Text
		if _, err := tx.ExecContext(ctx, `INSERT INTO notes(user_id,type,title,content,source_text,tags) VALUES($1,'sentence',$2,$3,$4,ARRAY['自习室'])`, uid, "日语学习 · "+m.ID, m.Text, "/study?source="+m.ID); err != nil {
			return fmt.Errorf("save excerpt: %w", err)
		}
	case "open", "start", "next":
		if m.Op == "start" {
			if !s.validQueue(c, m) {
				return conflict("请按当前计划重新选题")
			}
			if s.Run != "" {
				if !strings.HasPrefix(m.Mode, "module") || s.Paused != nil || m.Mode == s.Mode {
					return conflict("请先继续或结束上一轮")
				}
				s.Paused = &Round{s.Run, s.Current, s.Mode, s.Queue, s.Done}
			}
			if len(m.Queue) == 0 {
				return conflict("暂时没有待练项")
			}
			for _, id := range m.Queue {
				if c.Items[id].ID == "" {
					return conflict("题目不存在")
				}
			}
			s.Run = m.Key
			s.Mode = m.Mode
			s.Done = nil
			s.Queue = m.Queue
			s.Current = ""
		}
		if m.Op != "open" {
			if s.Current != "" {
				if !s.First[s.Current].First && !c.Items[s.Current].Observe {
					return conflict("请先完成当前题")
				}
				s.Done = append(s.Done, s.Current)
			}
			if len(s.Queue) == 0 {
				if strings.HasPrefix(s.Mode, "module") {
					s.Finished[s.Mode] = true
				}
				s.finish()
				return nil
			}
			s.Current = s.Queue[0]
			s.Queue = s.Queue[1:]
			if s.Current == "west" && s.exposed(c.Items["west"]) && !s.exposed(c.Items["altPlace"]) {
				s.Current = "altPlace"
				if len(s.Queue) > 0 && s.Queue[0] == "hour" {
					s.Queue[0] = "altTime"
				}
			}
			m.ID = s.Current
			q = c.Items[s.Current]
		}
		if q.ID == "" {
			return conflict("未知题目")
		}
		if q.Reading && strings.HasPrefix(q.ID, "gist") {
			s.Seen["reading"+fmt.Sprint(q.NBook)] = "started"
		}
		if q.Card && q.F == 0 && s.Run != "" {
			s.Seen["round:"+q.Word] = s.Run
		}
		s.Page = m.ID
		s.show(q)
	case "end":
		s.finish()
	case "draft", "compare":
		for _, in := range m.Inputs {
			if c.Items[in.ID].ID == "" {
				return conflict("无效草稿")
			}
			s.Drafts[in.ID] = in
			if m.Op == "compare" && s.Originals[in.ID] == "" && strings.TrimSpace(in.Answer) != "" {
				s.Originals[in.ID] = in.Answer
				if shown := c.Items[in.ID]; shown.Shadow {
					s.revealLine(shown, "跟读对照")
				}
			}
		}
	case "help":
		if m.Text == "精读" || m.Text == "回看正文" {
			if m.Book < 0 || m.Book >= len(c.Books) {
				return conflict("无效材料")
			}
			s.help(fmt.Sprint("gist", m.Book), m.Text)
			s.help(fmt.Sprint("proof", m.Book), m.Text)
			break
		}
		if q.ID == "" {
			return conflict("未知题目")
		}
		if m.Text == "翻面" || q.Card {
			s.Seen[q.Word] = s.Day
			if s.Run != "" {
				s.Seen["round:"+q.Word] = s.Run
			}
		}
		if m.Text == "看稿" && q.Fact != "" && s.Seen[q.Fact] == "" {
			s.Seen[q.Fact] = q.owner()
		}
		if m.Text == "看稿" && (q.ID == "west" || q.ID == "hour") {
			s.help("west", m.Text)
			s.help("hour", m.Text)
		}
		if m.Text == "看稿" && q.Blind {
			for i := 0; i < 4; i++ {
				s.help(fmt.Sprintf("dict%d%d", q.NBook, i), m.Text)
			}
			s.help(fmt.Sprint("place", q.NBook), m.Text)
			s.help(fmt.Sprint("time", q.NBook), m.Text)
		}
		if m.Text == "看稿" && q.Fact == "day0" && q.Family == "replacement" {
			s.help("altPlace", m.Text)
			s.help("altTime", m.Text)
		}
		if q.Dict || q.Shadow {
			s.revealLine(q, m.Text)
		}
		if s.Originals[q.ID] == "" {
			s.help(q.ID, m.Text)
		}
	case "submit":
		if len(m.Inputs) < 1 || len(m.Inputs) > 2 {
			return conflict("请逐题提交")
		}
		for _, in := range m.Inputs {
			q := c.Items[in.ID]
			if len(in.Answer) > 3000 || len(in.Final) > 3000 || q.ID == "" || (!in.Reveal && strings.TrimSpace(in.Answer) == "") {
				return conflict("请先作答")
			}
			if s.First[in.ID].First && m.Mode != "retry" {
				return conflict("首答已保存，请主动选择重做")
			}
			if strings.HasPrefix(q.ID, "proof") && !s.First[fmt.Sprint("gist", q.NBook)].First {
				return conflict("请先回答大意")
			}
			if q.Self && !q.Card && s.Originals[in.ID] == "" {
				return conflict("请先保存初稿")
			}
			a := s.grade(c, in, s.Day)
			raw, err := json.Marshal(a)
			if err != nil {
				return fmt.Errorf("encode attempt: %w", err)
			}
			if _, err := tx.ExecContext(ctx, "INSERT INTO study_attempts(user_id,revision,item,day,first_try,result) VALUES($1,$2,$3,$4,$5,$6)", uid, s.Revision, q.ID, s.Day, a.First, string(raw)); err != nil {
				return fmt.Errorf("save attempt: %w", err)
			}
			if a.First && a.Result == "错误" && !in.Reveal {
				if strings.HasPrefix(q.ID, "gist") {
					q.Why = ""
				}
				if _, err := tx.ExecContext(ctx, `INSERT INTO mistakes(user_id,module,item_key,prompt,user_answer,correct_answer,explanation,source_path)
 VALUES($1,'study',$2,$3,$4,$5,$6,$7) ON CONFLICT(user_id,module,item_key) DO NOTHING`, uid, q.ID, q.Title+" "+q.Q, in.Answer, q.Answer, q.Why, "/study?source="+q.ID); err != nil {
					return fmt.Errorf("save mistake: %w", err)
				}
			}
		}
	default:
		return conflict("未知操作")
	}
	return nil
}
