package study

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"japanese-learning-app/internal/data/postgres"
	"japanese-learning-app/internal/httputil"
	"japanese-learning-app/internal/module/user"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
)

type View struct {
	State
	Plan      Plan
	Items     map[string]Question
	Materials []Book
	Cards     map[string]map[string]any
	Spans     map[string][]int
	History   []Attempt
}

func (s State) view(c Catalog) View {
	v := View{State: s, Plan: s.plan(c), Items: map[string]Question{}, Materials: slices.Clone(c.Books), Spans: c.Spans, Cards: map[string]map[string]any{}}
	for n, b := range v.Materials {
		b.R = slices.Clone(b.R)
		b.L = slices.Clone(b.L)
		for i, line := range b.R {
			if len(s.Aids[fmt.Sprint("gist", n)]) == 0 && len(s.Aids[fmt.Sprint("proof", n)]) == 0 && !s.First[fmt.Sprint("proof", n)].First {
				b.R[i] = line[:1]
			}
		}
		for i := range b.L {
			id := fmt.Sprintf("dict%d%d", n, i)
			if !slices.Contains(s.Aids[id], "关键词") && !s.First[id].First {
				b.L[i] = nil
			}
		}
		v.Materials[n] = b
	}
	for id, q := range c.Items {
		if q.Card && s.Page == id && (q.F == 0 || len(s.Aids[id]) > 0 || s.First[id].First) {
			v.Cards[id] = c.Words[q.N]
		}
		if id != s.Page && !q.Blind && !s.First[id].First {
			v.Items[id] = Question{ID: id, Title: q.Title, Cost: q.Cost, Sound: q.Sound, Target: q.Target, F: q.F, N: q.N, Blind: q.Blind, NBook: q.NBook, Track: q.Track}
			continue
		}
		q.Exposed = s.exposed(q)
		q.Accept = nil
		answered := s.First[id].First
		if q.Reading && !s.First[fmt.Sprint("proof", q.NBook)].First {
			answered = false
		}
		if !answered {
			q.Source = ""
			q.Why = ""
			if q.Reading {
				q.Pos = -1
			}
			if !q.Self || s.Originals[id] == "" && len(s.Aids[id]) == 0 {
				q.Answer = ""
			}
			if !slices.Contains(s.Aids[id], "提示") {
				q.Hint = ""
			}
			if !slices.Contains(s.Aids[id], "看稿") {
				q.Script = ""
			}
		}
		if q.Dict && !answered && !slices.Contains(s.Aids[id], "词块拼句") {
			q.Tiles = nil
		}
		if q.Word != "" && q.Track != "" && !answered {
			q.Word = ""
		}
		v.Items[id] = q
	}
	return v
}
func (h *Handler) Register(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/v1/study", h.serve)
	mux.HandleFunc("POST /api/v1/study", h.serve)
}
func (h *Handler) serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	uid, ok := user.UserIDFromContext(r.Context())
	if !ok {
		httputil.WriteError(w, 401, "ERR_UNAUTHORIZED", "请先登录", "")
		return
	}
	fail := func(err error) {
		var e conflict
		if errors.As(err, &e) {
			httputil.WriteError(w, 409, "STUDY_CONFLICT", string(e), "")
			return
		}
		slog.Error("study request", "user", uid, "error", err)
		httputil.WriteError(w, 500, "STUDY_FAILED", "学习记录暂时无法同步", "")
	}
	if r.Method == "POST" {
		var m Command
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536)).Decode(&m); err != nil || m.Revision == "" {
			httputil.WriteError(w, 400, "BAD_COMMAND", "请检查题目版本", "")
			return
		}
		version, err := h.update(r.Context(), uid, m)
		if err != nil {
			fail(err)
			return
		}
		httputil.WriteJSON(w, 200, httputil.APIResponse{Data: version})
		return
	}
	tx, err := h.db.BeginTx(r.Context(), &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		fail(err)
		return
	}
	defer tx.Rollback()
	if r.URL.Query().Has("review") {
		h.serveWordReview(w, r, tx, uid, fail)
		return
	}
	s, c, err := h.load(r.Context(), tx, uid, false)
	if err != nil {
		fail(err)
		return
	}
	v := s.view(c)
	if r.URL.Query().Has("summary") {
		summary := map[string]Question{}
		for id, q := range v.Items {
			if id == s.Page || id == s.Current || s.Drafts[id].ID != "" || s.Due[q.Target].ID == id || v.Plan.Next[q.Target] == id || slices.Contains(v.Plan.List, id) {
				summary[id] = Question{ID: id, Cost: q.Cost, Title: q.Title, Word: q.Word, F: q.F, Target: q.Target}
			}
		}
		httputil.WriteLargeJSON(w, r, httputil.APIResponse{Data: map[string]any{"Current": s.Current, "Day": s.Day, "Due": s.Due, "Plan": v.Plan, "Prefs": s.Prefs, "Items": summary, "Page": s.Page, "Unsubmitted": s.Page != "" && s.Page != "summary" && !s.First[s.Page].First, "Drafts": s.Drafts}})
		return
	}
	rows, err := tx.QueryContext(r.Context(), "SELECT result FROM study_attempts WHERE user_id=$1 AND day>=$2 ORDER BY id DESC", uid, shift(s.Day, -29))
	if err != nil {
		fail(err)
		return
	}
	defer rows.Close()
	for rows.Next() {
		var raw []byte
		var a Attempt
		if err := rows.Scan(&raw); err != nil {
			fail(err)
			return
		}
		if err := json.Unmarshal(raw, &a); err != nil {
			fail(err)
			return
		}
		if c.Items[a.ID].Observe {
			continue
		}
		v.History = append(v.History, a)
	}
	if err := rows.Err(); err != nil {
		fail(err)
		return
	}
	httputil.WriteLargeJSON(w, r, httputil.APIResponse{Data: v})
}

// The client checks ReviewWordID against the queue before mounting an editor.
// A pinned card may already have dropped out of the due queue.
func (h *Handler) serveWordReview(w http.ResponseWriter, r *http.Request, tx *sql.Tx, uid int64, fail func(error)) {
	params := r.URL.Query()
	level := params.Get("review")
	switch level {
	case "all":
		level = ""
	case "N1", "N2", "N3", "N4", "N5":
	default:
		httputil.WriteError(w, 400, "ERR_INVALID_LEVEL", "invalid level", "")
		return
	}
	var id int64
	var err error
	if params.Has("at") {
		id, err = strconv.ParseInt(params.Get("at"), 10, 64)
		if err != nil || id <= 0 {
			httputil.WriteError(w, 400, "ERR_INVALID_WORD", "invalid word", "")
			return
		}
	} else {
		id, err = postgres.FirstDueWordID(r.Context(), tx, uid, level, h.now().In(h.loc))
		if err != nil {
			fail(err)
			return
		}
	}
	s, c, err := h.readState(r.Context(), tx, uid, false, &id)
	if err != nil {
		fail(err)
		return
	}
	// Preserve the same exposure rules as the full view for the ability link.
	items := map[string]Question{}
	next := map[string]string{}
	if len(s.Due) > 0 {
		view := s.view(c)
		for _, d := range s.Due {
			q := view.Items[d.ID]
			if q.Word != "" {
				items[d.ID] = Question{ID: d.ID, Word: q.Word, F: q.F, Target: q.Target}
				next[q.Target] = view.Plan.Next[q.Target]
			}
		}
	}
	httputil.WriteLargeJSON(w, r, httputil.APIResponse{Data: map[string]any{
		"ReviewWordID": id, "Version": s.Version, "Revision": s.Revision, "Day": s.Day, "Prefs": s.Prefs,
		"Practice": s.Practice, "Due": s.Due, "Items": items, "Plan": map[string]any{"Next": next},
		"Seen": map[string]string{fmt.Sprintf("word:%d", id): s.Seen[fmt.Sprintf("word:%d", id)]},
	}})
}
