package study

import (
	"cmp"
	"slices"
	"strings"
)

type Plan struct {
	List          []string
	Held, Next    map[string]string
	Return, First bool
}

func (s State) returning() bool {
	return s.Day != "" && (s.ReturnDay == s.Day || s.LastPractice != "" && s.LastPractice <= shift(s.Day, -4))
}
func (s *State) roll(day string) {
	s.Day = day
	if s.Prefs.On != day {
		s.Prefs.On = day
		s.Prefs.Minutes = s.Prefs.Usual
		if s.LastPractice == "" && s.Version == 0 {
			s.Prefs.Minutes = 3
		}
		if s.returning() {
			s.ReturnDay = day
			s.Prefs.Minutes = 3
		}
		s.Prefs.Quiet = false
		s.Prefs.Rest = false
	}
}
func (s State) next(c Catalog, t string) string {
	pool := c.Variants[t]
	if len(pool) == 0 {
		pool = []string{t}
	}
	for _, id := range pool {
		q := c.Items[id]
		if q.ID != "" && !s.First[id].First && !s.exposed(q) && (id != "delay2" || s.First["intro"].Day != s.Day) {
			return id
		}
	}
	return ""
}
func (s State) plan(c Catalog) Plan {
	p := Plan{Held: map[string]string{}, Next: map[string]string{}, First: s.LastPractice == "", Return: s.returning()}
	var due []string
	for target, d := range s.Due {
		p.Next[target] = s.next(c, target)
		if d.Day <= s.Day {
			due = append(due, target)
		}
	}
	rank := func(t string) int {
		d := s.Due[t]
		if d.Weak != "" {
			return 0
		}
		if d.Reason == "辅助" || d.Reason == "新授" {
			return 1
		}
		return 2
	}
	prefer := func(t string) int {
		q := c.Items[p.Next[t]]
		if q.Sound && s.Prefs.Prefer == "听说" || !q.Sound && s.Prefs.Prefer == "读写" {
			return 0
		}
		return 1
	}
	stable := func(t string) string {
		switch t {
		case "v32":
			return "0"
		case "commute":
			return "1"
		case "exist":
			return "2"
		case "reply":
			return "3"
		}
		return t
	}
	slices.SortFunc(due, func(a, b string) int {
		return cmp.Or(strings.Compare(s.Due[a].Day, s.Due[b].Day), rank(a)-rank(b), prefer(a)-prefer(b), strings.Compare(stable(a), stable(b)))
	})
	left := s.Prefs.Minutes
	for _, t := range due {
		id := p.Next[t]
		q := c.Items[id]
		switch {
		case s.Prefs.Rest:
			p.Held[t] = "今日休息"
		case id == "":
			p.Held[t] = "待新题"
		case q.Sound && s.Prefs.Quiet:
			p.Held[t] = "安静模式暂缓"
		case q.Cost > left:
			p.Held[t] = "超出时长"
		default:
			p.List = append(p.List, id)
			left -= q.Cost
		}
	}
	if !s.Prefs.Rest && !p.Return && len(p.Held) == 0 && left >= 3 && !s.First["intro"].First && (p.First || !s.Prefs.Quiet) {
		p.List = append(p.List, "intro")
	}
	return p
}

func (s State) validQueue(c Catalog, m Command) bool {
	groups := map[string][]string{
		"module0":      {"invite", "bag"},
		"module1":      {"v00", "v01", "v02", "v10", "v21", "v32", "v40", "v52", "v60"},
		"module1quiet": {"v00", "v01", "v02", "v10", "v32", "v52", "v60"},
		"module2":      {"observe", "action", "exist"},
		"module3":      {"west", "hour"},
		"module4":      {"speak"},
		"module5":      {"tell", "build"},
		"module6":      {"reply"},
		"quiz":         {"hear", "qpart", "qreply"},
	}
	if s.Prefs.Quiet {
		groups["quiz"][0] = "text"
	}
	if m.Mode == "today" {
		return slices.Equal(m.Queue, s.plan(c).List)
	}
	return len(m.Queue) > 0 && slices.Equal(m.Queue, groups[m.Mode])
}
func (s *State) finish() {
	s.LastRun = s.Run
	s.Run = ""
	s.Current = ""
	s.Queue = nil
	s.Page = "summary"
	if r := s.Paused; r != nil {
		s.Run = r.Run
		s.Mode = r.Mode
		s.Current = r.Current
		s.Queue = r.Queue
		s.Done = r.Done
		s.Paused = nil
	}
}
