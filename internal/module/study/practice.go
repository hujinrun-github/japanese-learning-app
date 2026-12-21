package study

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

// Practice is the bookmark and immutable first response for one library item.
// The existing module endpoints remain authoritative for graded submissions.
type Practice struct {
	ID, Title, Path, Draft, Original, Due, Step, Aid string
	First, Last                                      Attempt
	Changed                                          int
	Heard, Read                                      bool
}

func (s *State) practice(ctx context.Context, tx *sql.Tx, uid int64, m Command) error {
	parts := strings.Split(m.ID, ":")
	if len(parts) != 3 || len(m.ID) > 100 || len(m.Text) > 20000 || len(m.Page) > 1500 {
		return conflict("无效的练习参数")
	}
	kind, id, part := parts[0], parts[1], parts[2]
	if ok, _ := regexp.MatchString("^[a-zA-Z0-9_-]+$", id); !ok {
		return conflict("无法定位材料")
	}
	if kind != "writing" {
		if n, e := strconv.ParseInt(id, 10, 64); e != nil || n <= 0 || strconv.FormatInt(n, 10) != id {
			return conflict("材料编号无效")
		}
	}
	if s.Practice == nil {
		s.Practice = map[string]Practice{}
	}
	w := s.Practice[m.ID]
	w.ID = m.ID
	w.Changed = s.Version + 1
	var err error
	var expected, reading string
	var objective, audio bool
	idx, e := strconv.Atoi(part)
	route := ""
	switch kind {
	case "word":
		if e != nil || idx < 0 || idx > 7 || len(part) != 1 {
			return conflict("请选择练法")
		}
		var meaning string
		err = tx.QueryRowContext(ctx, "SELECT kanji_form,reading,meaning FROM words WHERE id=$1", id).Scan(&w.Title, &reading, &meaning)
		if w.Title == "" {
			w.Title = reading
		}
		expected = w.Title
		if idx == 1 {
			expected = meaning
		}
		if idx == 3 {
			expected = reading
		}
		objective = idx >= 1 && idx <= 6
		audio = idx == 2 || idx == 4
		route = "/words/review"
		w.Path = route + "?word_id=" + id + "&form=" + part
		if idx == 0 || idx == 7 {
			if m.Mode == "aid" || m.Mode == "answer" || m.Mode == "seen" {
				s.Seen["word:"+id] = s.Day
			}
		} else if !w.First.First {
			if s.Seen["word:"+id] == s.Day {
				w.Aid = "已看词卡"
			}
			if (idx == 4 || idx == 5 || idx == 6) && s.Seen["form:"+id] == s.Day {
				w.Aid = "已见词形"
			}
		}
		if idx == 1 || idx == 3 || m.Mode == "answer" {
			s.Seen["form:"+id] = s.Day
		}
	case "lesson", "listening", "detail":
		if e != nil || idx < 0 || idx > 100000 {
			return conflict("句号无效")
		}
		err = tx.QueryRowContext(ctx, `SELECT l.title,coalesce((SELECT string_agg(t->>'surface','' ORDER BY pos) FROM jsonb_array_elements(s.tokens) WITH ORDINALITY AS a(t,pos)),'') FROM lessons l JOIN lesson_sentences s ON l.id=s.lesson_id WHERE l.id=$1 AND s.position=$2`, id, idx).Scan(&w.Title, &expected)
		objective = true
		route = "/" + kind + "/" + id
		w.Path = route + "#sentence-" + part
		if kind == "detail" && err == nil {
			switch {
			case w.Title == "私の一日" && idx == 0 && expected == "毎朝、七時に起きます。":
				expected = "七時"
			case w.Title == "はじめまして" && idx == 2 && expected == "東京大学の三年生です。":
				expected = "三年生"
			default:
				return conflict("原文已变化，请先阅读本篇")
			}
			route = "/lesson/" + id
			w.Path = route + "?mode=detail#sentence-" + part
		}
		if kind == "listening" {
			w.Path = route + "?sentence=" + part
			audio = true
		}
	case "particle":
		route = "/grammar"
		objective = true
		switch m.ID {
		case "particle:1:time":
			w.Title = "时间点 · 七時"
			expected = "に"
		case "particle:2:place":
			w.Title = "动作地点 · 図書館"
			expected = "で"
		default:
			return conflict("语境无效")
		}
		w.Path = route + "?focus=" + part
	case "grammar":
		if e != nil || idx <= 0 {
			return conflict("语法题号无效")
		}
		err = tx.QueryRowContext(ctx, `SELECT p.name,q.answer FROM grammar_points p JOIN grammar_quiz_questions q ON p.id=q.grammar_point_id WHERE p.id=$1 AND q.id=$2`, id, idx).Scan(&w.Title, &expected)
		objective = true
		route = "/grammar/" + id
		w.Path = route + "?quiz=1#quiz-" + part
	case "question":
		if part != "sentence" && part != "input" {
			return conflict("写作题型无效")
		}
		err = tx.QueryRowContext(ctx, "SELECT left(prompt,80), coalesce(expected_answer,'') FROM writing_questions WHERE id=$1 AND type=$2", id, part).Scan(&w.Title, &expected)
		objective = part == "input"
		route = "/writing/questions"
		w.Path = route + "?question_id=" + id
	case "writing":
		if part != "essay" && part != "sentence" {
			return conflict("写作类型无效")
		}
		err = tx.QueryRowContext(ctx, "SELECT title FROM writing_topics WHERE id=$1", id).Scan(&w.Title)
		route = "/writing/practice"
		w.Path = route + "?topic_id=" + id + "&type=" + part
	case "speaking", "shadowing":
		if part != "voice" {
			return conflict("口语任务无效")
		}
		query := "SELECT coalesce(nullif(title,''),left(text,60)) FROM speaking_materials WHERE id=$1"
		route = "/speaking"
		w.Path = route + "?material_id=" + id
		if kind == "shadowing" {
			query = "SELECT title FROM lessons WHERE id=$1 AND shadowing_enabled"
			route = "/lesson/" + id + "/shadowing"
			w.Path = route
		}
		err = tx.QueryRowContext(ctx, query, id).Scan(&w.Title)
	case "translation":
		if part != "jp2cn" && part != "cn2jp" {
			return conflict("翻译方向无效")
		}
		err = tx.QueryRowContext(ctx, "SELECT left(source_text,80) FROM translation_sentences WHERE id=$1 AND direction=$2", id, part).Scan(&w.Title)
		route = "/translation/practice"
		w.Path = route + "?sentence_id=" + id
	default:
		return conflict("不支持的材料")
	}
	if errors.Is(err, sql.ErrNoRows) {
		return conflict("原材料不存在，请重新选择")
	}
	if err != nil {
		return fmt.Errorf("load practice material: %w", err)
	}
	if m.Page != "" {
		u, e := url.Parse(m.Page)
		if e != nil || u.IsAbs() || u.Host != "" || u.Path != route || strings.Contains(m.Page, "\\") {
			return conflict("来源路径无效")
		}
		canonical, _ := url.Parse(w.Path)
		params := canonical.Query()
		for _, k := range []string{"level", "status", "q", "plan_slot", "plan_task", "queue", "limit", "mode", "source_id", "from", "review", "back", "page"} {
			if v := u.Query().Get(k); v != "" && !(k == "mode" && kind == "detail") {
				params.Set(k, v)
			}
		}
		canonical.RawQuery = params.Encode()
		w.Path = canonical.String()
	}
	switch m.Mode {
	case "seen":
		if kind != "word" {
			return conflict("请指定词条")
		}
	case "read":
		if kind != "lesson" {
			return conflict("只有课文可标记已读")
		}
		w.Read = true
	case "heard":
		if !audio {
			return conflict("无需播放")
		}
		w.Heard = true
	case "aid":
		if m.Text == "" {
			return conflict("请选择辅助方式")
		}
		w.Aid = m.Text
	case "draft", "revise", "retry":
		if m.Mode == "retry" {
			if !w.First.First {
				return conflict("请先作答")
			}
			w.Draft = ""
			w.Heard = false
			w.Step = "retry"
		} else {
			if w.Step == "done" {
				return conflict("首答已保存，请选择重做")
			}
			w.Draft = m.Text
			if m.Mode == "revise" {
				if strings.TrimSpace(m.Text) == "" {
					return conflict("请先写初稿")
				}
				if w.Original == "" {
					w.Original = m.Text
				}
				w.Step = "revise"
			} else if w.Step == "" {
				w.Step = "draft"
			}
		}
	case "answer":
		if w.Step == "done" {
			return conflict("首答已保存，请选择重做")
		}
		if strings.TrimSpace(m.Text) == "" || audio && !w.Heard {
			return conflict("请先听完并作答")
		}
		if (kind == "writing" || kind == "question" && !objective) && w.Step != "revise" {
			return conflict("请先保存初稿")
		}
		a := Attempt{Input: Input{ID: m.ID, Answer: m.Text}, Day: s.Day, Target: m.ID, Draft: w.Original, First: !w.First.First, Self: !objective, Result: "待核验"}
		if objective {
			if expected == "" {
				return conflict("缺少核对依据，保留待练")
			}
			a.Correct = clean(m.Text) == clean(expected) && clean(expected) != ""
			if kind == "word" && idx == 4 {
				a.Correct = a.Correct || clean(m.Text) == clean(reading)
			}
			if kind == "question" || kind == "grammar" || kind == "particle" || kind == "detail" || kind == "word" && idx == 1 {
				a.Correct = strings.TrimSpace(m.Text) == strings.TrimSpace(expected)
			}
			a.Formal = a.First
			if w.Aid != "" {
				a.Aids = []string{w.Aid}
			}
			a.Result = "错误"
			if a.Correct {
				a.Result = "独立"
				if w.Aid != "" {
					a.Result = "辅助"
				}
				if !a.First {
					a.Result = "复练正确"
					if !w.First.Correct {
						a.Result = "已纠正"
					}
				}
			}
			a.Correction = expected
		} else if kind == "word" && idx == 0 {
			a.Result = "新授"
			a.Self = false
		} else if kind == "speaking" || kind == "shadowing" || kind == "word" {
			a.Result = "自评"
		}
		if a.First || w.Due <= s.Day {
			w.Due = shift(s.Day, 1)
			if a.Result == "独立" {
				w.Due = shift(s.Day, 3)
			}
		}
		a.Due = w.Due
		if a.First {
			w.First = a
		}
		w.Last = a
		w.Step = "done"
		w.Draft = ""
		s.LastPractice = s.Day
		raw, e := json.Marshal(a)
		if e != nil {
			return fmt.Errorf("encode practice: %w", e)
		}
		if _, e = tx.ExecContext(ctx, "INSERT INTO study_attempts(user_id,revision,item,day,first_try,result) VALUES($1,$2,$3,$4,$5,$6)", uid, s.Revision, m.ID, s.Day, a.First, string(raw)); e != nil {
			return fmt.Errorf("store practice: %w", e)
		}
		if objective && !a.Correct && a.First && kind != "grammar" {
			if _, e = tx.ExecContext(ctx, `INSERT INTO mistakes(user_id,module,item_key,prompt,user_answer,correct_answer,explanation,source_path) VALUES($1,'study',$2,$3,$4,$5,$6,$7) ON CONFLICT(user_id,module,item_key) DO NOTHING`, uid, m.ID, w.Title, m.Text, expected, "回到原题，对照原文订正。", w.Path); e != nil {
				return fmt.Errorf("store correction: %w", e)
			}
		}
	default:
		return conflict("无效练习操作")
	}
	s.Practice[m.ID] = w
	return nil
}
