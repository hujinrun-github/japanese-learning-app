package study

import (
	"fmt"
	"golang.org/x/text/unicode/norm"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
)

type Input struct {
	ID, Answer, Method, Final string
	Checks                    []bool
	Tiles                     []string
	Reveal                    bool
}
type Attempt struct {
	Input
	Result, Day, Due, Draft, Target, Correction, Run        string
	Aids                                                    []string
	Formal, First, New, Correct, Quiz, Early, Self, Learned bool
	Score                                                   int
}
type Schedule struct {
	ID, Day, Reason, Weak, ResolvedBy string
	Stage                             int
}
type Play struct {
	Track      string
	Start, End int
	Rate       float64
	Complete   bool
}
type Prefs struct {
	Goal, Usual, Minutes, Theme, Route int
	Prefer, On                         string
	Quiet, Rest                        bool
}
type Bookmark struct {
	Sentence, Seconds int
	Read, Ruby, Large bool
}
type Round struct {
	Run, Current, Mode string
	Queue, Done        []string
}
type State struct {
	Practice                                              map[string]Practice
	Paused                                                *Round
	Days                                                  []string
	ReturnDay, LastRun                                    string
	Version                                               int
	Revision, Day, Page, Current, LastPractice, Run, Mode string
	Prefs                                                 Prefs
	Due                                                   map[string]Schedule
	First, Last                                           map[string]Attempt
	Drafts                                                map[string]Input
	Originals, Seen, Notes                                map[string]string
	Aids                                                  map[string][]string
	Heard, Finished                                       map[string]bool
	Books                                                 [2]Bookmark
	Queue, Done                                           []string
}

func initial() State {
	return State{Revision: revision, Prefs: Prefs{Goal: 4, Usual: 8, Minutes: 8}, Due: map[string]Schedule{}, First: map[string]Attempt{}, Last: map[string]Attempt{}, Drafts: map[string]Input{}, Originals: map[string]string{}, Seen: map[string]string{}, Notes: map[string]string{}, Aids: map[string][]string{}, Heard: map[string]bool{}, Finished: map[string]bool{}}
}
func shift(day string, n int) string {
	d, err := time.Parse(time.DateOnly, day)
	if err != nil {
		return ""
	}
	return d.AddDate(0, 0, n).Format(time.DateOnly)
}
func (s *State) help(id, why string) {
	if !s.First[id].First && !slices.Contains(s.Aids[id], why) {
		s.Aids[id] = append(s.Aids[id], why)
	}
}
func (s *State) play(c Catalog, p Play) {
	if p.End <= p.Start || p.Start < 0 {
		return
	}
	page := c.Items[s.Page]
	if page.Fact != "" && page.Track == p.Track && s.Seen[page.Fact] == "" {
		s.Seen[page.Fact] = page.owner()
	}
	for id, q := range c.Items {
		if q.Track == "" || q.Self {
			continue
		}
		matched := q.Track == p.Track
		duration := c.Durations[q.Track]
		if strings.HasPrefix(q.Track, "testL") {
			duration = c.Spans[fmt.Sprintf("%d0", q.NBook*3+2)][1]
		}
		complete := matched && p.Complete && p.Start == 0 && p.End >= duration-80
		if q.Blind || q.Dict {
			key := fmt.Sprintf("%d%d", 3*q.NBook+1, q.Pos)
			span := c.Spans[key]
			offset := span[0] - c.Spans[key[:1]+"0"][0]
			if p.Track == fmt.Sprint("all", q.NBook) {
				matched = p.Start < offset+span[1] && p.End > offset
				complete = matched && p.Start == 0 && p.Complete && p.End >= offset+span[1]-20
				if q.Blind {
					last := c.Spans[key[:1]+"3"]
					complete = complete && p.End >= last[0]+last[1]-c.Spans[key[:1]+"0"][0]-20
				}
			} else if p.Track == fmt.Sprintf("l%d%d", q.NBook, q.Pos) {
				matched = p.Start < span[1]
				complete = complete && p.End >= span[1]-20
				if q.Blind && matched {
					s.help(id, "分句精听")
				}
			}
		}
		if q.Part() != "" {
			if p.Track == q.Part() {
				matched = true
				s.help(id, "分句精听")
			}
			if p.Track == "msg" {
				matched = (id == "west" && p.Start < 4150) || (id == "hour" && p.End > 4150)
			}
		}
		if q.Track == p.Track && q.Track != "" && page.Track == p.Track && page.ID != q.ID && page.Family != q.Family && q.Fact != "" {
			continue
		}
		if !matched {
			continue
		}
		if p.Rate < 1 {
			s.help(id, "实际慢听")
		}
		if complete && p.Rate == 1 {
			s.Heard[id] = true
		}
	}
}
func (q Question) Part() string {
	if q.ID == "west" {
		return "side"
	}
	if q.ID == "hour" {
		return "clock"
	}
	return ""
}
func (q Question) owner() string {
	if q.Family != "" {
		return q.Family
	}
	return q.ID
}
func (s State) exposed(q Question) bool {
	return q.Fact != "" && s.Seen[q.Fact] != "" && s.Seen[q.Fact] != q.owner()
}
func (s *State) show(q Question) {
	if q.Expose != "" {
		s.Seen[q.Expose] = "context"
	}
	if q.Fact != "" && q.Track == "" && s.Seen[q.Fact] == "" {
		s.Seen[q.Fact] = q.owner()
	}
	if q.ID == "qreply" || q.ID == "qpart" {
		if s.Seen["aquarium"] == "" {
			s.Seen["aquarium"] = "context"
		}
	}
	if q.Word != "" && q.F == 0 {
		s.Seen[q.Word] = s.Day
	}
	if q.Word != "" && q.Body == q.Word && q.F != 7 {
		s.Seen["form:"+q.Word] = s.Day
	}
}
func clean(t string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || unicode.IsPunct(r) {
			return -1
		}
		if r >= 'ァ' && r <= 'ヶ' {
			return r - 96
		}
		return unicode.ToLower(r)
	}, norm.NFKC.String(t))
}

// Each accepted reading comes from the target sentence. Do not fold other kanji with the same sound.
func align(a, b string) (int, string) {
	x, y := []rune(clean(a)), []rune(clean(b))
	d := make([][]int, len(x)+1)
	for i := range d {
		d[i] = make([]int, len(y)+1)
		for j := range d[i] {
			if i == 0 || j == 0 {
				d[i][j] = i + j
				continue
			}
			cost := 0
			if x[i-1] != y[j-1] {
				cost = 1
			}
			d[i][j] = min(d[i-1][j]+1, d[i][j-1]+1, d[i-1][j-1]+cost)
		}
	}
	i, j := len(x), len(y)
	score := 100 - d[i][j]*100/max(i, j, 1)
	var fixes []string
	for i > 0 || j > 0 {
		switch {
		case i > 0 && j > 0 && x[i-1] == y[j-1]:
			i--
			j--
		case i > 0 && j > 0 && d[i][j] == d[i-1][j-1]+1:
			fixes = append(fixes, fmt.Sprintf("第 %d 拍 %c → %c", j, x[i-1], y[j-1]))
			i--
			j--
		case j > 0 && d[i][j] == d[i][j-1]+1:
			fixes = append(fixes, fmt.Sprintf("第 %d 拍缺 %c", j, y[j-1]))
			j--
		default:
			fixes = append(fixes, fmt.Sprintf("第 %d 拍多 %c", i, x[i-1]))
			i--
		}
	}
	slices.Reverse(fixes)
	return score, strings.Join(fixes, " · ")
}

var annotatedReading = regexp.MustCompile(`\[([^/\]]+)/([^\]]+)\]`)

// Use only readings assigned to this sentence. A homophone from another
// sentence cannot be used to turn an unrelated written form into a match.
func sentenceReading(source, text string) string {
	for _, pair := range annotatedReading.FindAllStringSubmatch(source, -1) {
		text = strings.ReplaceAll(text, pair[1], pair[2])
	}
	return text
}

func (s *State) revealLine(q Question, why string) {
	s.help(fmt.Sprintf("dict%d%d", q.NBook, q.Pos), why)
	if q.Pos == 1 {
		s.help(fmt.Sprint("place", q.NBook), why)
	}
	if q.Pos == 3 {
		s.help(fmt.Sprint("time", q.NBook), why)
	}
}
func (s *State) grade(c Catalog, in Input, day string) Attempt {
	id := in.ID
	q := c.Items[id]
	d := s.Due[q.Target]
	a := Attempt{Input: in, Run: s.Run, Day: day, Target: q.Target, First: !s.First[id].First, Quiz: q.Quiz, Self: q.Self, Learned: q.Teach || q.Card && !q.Self, Draft: s.Originals[id], Score: -1}
	if q.Expose != "" {
		s.Seen[q.Expose] = "context"
	}
	a.New = a.First && !s.exposed(q)
	if q.Word != "" && s.Run != "" && s.Seen["round:"+q.Word] == s.Run && !q.Card {
		s.help(id, "本轮已看词卡")
	}
	if !a.New {
		s.help(id, "已见情境")
	}
	if q.Fact != "" && s.Seen[q.Fact] == "" {
		s.Seen[q.Fact] = q.owner()
	}
	if q.Word != "" && !q.Self && !q.Card {
		if s.Seen[q.Word] == day || q.F == 5 && s.Seen["form:"+q.Word] == day {
			s.help(id, "已看词卡")
		}
		if q.F != 7 {
			s.Seen["form:"+q.Word] = day
		}
	}
	if in.Reveal {
		s.help(id, "主动揭晓")
	}
	if in.Method == "拼句" && q.Dict {
		s.help(id, "词块拼句")
	}
	if q.Track != "" && !q.Self && !s.Heard[id] && len(s.Aids[id]) == 0 {
		s.help(id, "未核验完整播放")
	}
	a.Aids = slices.Clone(s.Aids[id])
	a.Early = d.Day > day
	a.Formal = a.New && !a.Early && !q.Self && !a.Learned && !q.Observe && !q.Quiz
	a.Correct = in.Answer == q.Answer
	for _, v := range q.Accept {
		if clean(in.Answer) == clean(v) {
			a.Correct = true
		}
	}
	if q.Dict || q.F == 3 || q.F == 4 {
		x, y := in.Answer, q.Answer
		if q.Dict {
			source := c.Books[q.NBook].L[q.Pos][0]
			x, y = sentenceReading(source, x), sentenceReading(source, y)
		}
		a.Score, a.Correction = align(x, y)
		if a.Correct {
			a.Score = 100
			a.Correction = ""
		}
		a.Correct = a.Score == 100
	}
	if in.Reveal {
		a.Correct = false
	}
	switch {
	case q.Observe:
		a.Result = "观察"
	case a.Learned:
		a.Result = "新授"
	case q.Self:
		a.Result = "自评需练"
		if in.Answer == "会用" && len(in.Checks) == len(q.Checks) && !slices.Contains(in.Checks, false) {
			a.Result = "自评会用"
		}
	case a.Correct && slices.Contains(a.Aids, "未核验完整播放"):
		a.Formal = false
		a.Result = "待核验"
	case !a.Correct:
		a.Result = "错误"
	case !a.First:
		a.Result = "已纠正"
	case len(a.Aids) > 0:
		a.Result = "辅助"
	default:
		a.Result = "独立"
	}

	if a.First && !q.Quiz && !q.Observe {
		if !q.Self && !a.Learned && a.Result == "错误" {
			d.Weak = id
			d.ResolvedBy = ""
		}
		if a.Result == "独立" && a.New && d.Weak != "" {
			d.Weak = ""
			d.ResolvedBy = id
		}
		if !a.Early && (a.New || q.Self) {
			gap := 1
			if a.Result == "独立" {
				gap = []int{3, 7, 14, 30}[min(3, d.Stage)]
				d.Stage = min(4, d.Stage+1)
			} else {
				d.Stage = 0
			}
			if a.Result == "自评会用" && len(a.Aids) == 0 {
				gap = 2
			}
			d.Day = shift(day, gap)
			d.ID = id
			d.Reason = a.Result
		}
		if d.Day != "" {
			s.Due[q.Target] = d
		}
	}
	a.Due = d.Day
	if a.First {
		s.First[id] = a
	}
	s.Last[id] = a
	if q.Dict || q.Shadow {
		s.revealLine(q, "已看原句")
	}
	delete(s.Drafts, id)
	if !q.Observe {
		s.LastPractice = day
	}
	return a
}
