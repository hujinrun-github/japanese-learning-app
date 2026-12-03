package studynotes

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

type Example struct {
	Japanese string `json:"japanese"`
	Chinese  string `json:"chinese"`
}

type Section struct {
	Title   string     `json:"title"`
	Lines   []string   `json:"lines,omitempty"`
	Headers []string   `json:"headers,omitempty"`
	Rows    [][]string `json:"rows,omitempty"`
}

type Document struct {
	Path     string    `json:"-"`
	Key      string    `json:"-"`
	Kind     string    `json:"-"`
	Level    string    `json:"-"`
	POS      string    `json:"-"`
	Reading  string    `json:"reading,omitempty"`
	Title    string    `json:"title"`
	Aliases  []string  `json:"aliases,omitempty"`
	Traits   []string  `json:"traits,omitempty"`
	Sections []Section `json:"sections,omitempty"`
	Examples []Example `json:"examples,omitempty"`
}

var (
	inlineReading   = regexp.MustCompile(`([\p{Han}々]+)\(([ぁ-ゖァ-ヺー]+)\)`)
	foreignGloss    = regexp.MustCompile(`(?i)\([a-z][a-z -]*\)$`)
	numberedHeading = regexp.MustCompile(`^\d+[.)、．]`)
	readingInTitle  = regexp.MustCompile(`\(([ぁ-ゖァ-ヺー]+)\)`)
	kanaOnly        = regexp.MustCompile(`^[ぁ-ゖァ-ヺー]+$`)
	wordTitle       = regexp.MustCompile(`^[\p{Han}々ぁ-ゖァ-ヺー]+$`)
	wikiLink        = regexp.MustCompile(`\[\[([^]\n]+)\]\]`)
	linkLabel       = regexp.MustCompile(`\[([^]\n]+)\]\([^)\n]+\)`)
	tableSeparator  = regexp.MustCompile(`^\|[\s:|-]+\|$`)
	levelList       = regexp.MustCompile(`\bN[1-5]\b`)
)

func Fold(value string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) || strings.ContainsRune("〜~", r) {
			return -1
		}
		if r >= 'ァ' && r <= 'ヶ' || r == 'ヽ' || r == 'ヾ' {
			return r - 0x60
		}
		return unicode.ToLower(r)
	}, norm.NFKC.String(strings.TrimSpace(value)))
}

// ExampleKey ignores layout and an optional final full stop while preserving questions and emphasis.
func ExampleKey(text string) string {
	sentence := strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return -1
		}
		return r
	}, norm.NFC.String(text))
	return strings.TrimRight(sentence, "。")
}

func ReadVault(base string) ([]Document, error) {
	root, err := os.OpenRoot(base)
	if err != nil {
		return nil, fmt.Errorf("open Japanese vault: %w", err)
	}
	defer root.Close()
	var docs []Document
	for _, category := range []string{"单词", "语法"} {
		before := len(docs)
		err := fs.WalkDir(root.FS(), category, func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() {
				if strings.HasPrefix(entry.Name(), ".") || strings.Contains(entry.Name(), "用法与") {
					if path != category {
						return fs.SkipDir
					}
				}
				return nil
			}
			name := entry.Name()
			if !entry.Type().IsRegular() || !strings.HasSuffix(name, ".md") || strings.HasPrefix(name, "00-") ||
				strings.HasPrefix(name, ".") || strings.Contains(strings.ToLower(name), "macbook") ||
				strings.Contains(strings.ToLower(name), "conflicted copy") || strings.Contains(name, "总览") {
				return nil
			}
			info, err := entry.Info()
			if err != nil {
				return err
			}
			if info.Size() > 1024*1024 {
				return fmt.Errorf("oversized note %s", path)
			}
			text, err := fs.ReadFile(root.FS(), path)
			if err != nil {
				return err
			}
			if !utf8.Valid(text) || len(strings.TrimSpace(string(text))) == 0 {
				return fmt.Errorf("empty or invalid UTF-8 note %s", path)
			}
			doc, err := parseNote(path, string(text))
			if err != nil {
				return err
			}
			docs = append(docs, doc)
			return nil
		})
		if err != nil {
			return nil, fmt.Errorf("scan Japanese vault %s: %w", category, err)
		}
		if len(docs) == before {
			return nil, fmt.Errorf("scan Japanese vault: %s has no notes", category)
		}
	}
	return docs, nil
}

func parseNote(path, source string) (Document, error) {
	doc := Document{Path: path}
	source = strings.TrimPrefix(strings.ReplaceAll(source, "\r\n", "\n"), "\ufeff")
	lines := strings.Split(source, "\n")
	var metadata = map[string]string{}
	if len(lines) > 0 && lines[0] == "---" {
		end := slices.Index(lines[1:], "---") + 1
		if end < 1 {
			return doc, fmt.Errorf("note %s has an unclosed header", path)
		}
		for _, line := range lines[1:end] {
			key, value, _ := strings.Cut(line, ":")
			metadata[strings.TrimSpace(key)] = strings.Trim(strings.TrimSpace(value), `"'`)
		}
		lines = lines[end+1:]
	}
	name := strings.TrimSuffix(filepath.Base(path), ".md")
	title := name
	for _, line := range lines {
		if head, ok := strings.CutPrefix(strings.TrimSpace(line), "# "); ok {
			title = strings.SplitN(head, " - ", 2)[0]
			break
		}
	}
	parts := strings.Split(path, "/")
	if parts[0] == "单词" {
		doc.Kind = "word"
		doc.POS = parts[1]
		for _, field := range []string{"単語", "原型"} {
			candidate := trimForeignGloss(norm.NFKC.String(metadata[field]))
			if wordTitle.MatchString(readingInTitle.ReplaceAllString(candidate, "")) {
				title = candidate
				break
			}
		}
		title = norm.NFKC.String(title)
		if !wordTitle.MatchString(readingInTitle.ReplaceAllString(title, "")) {
			title = trimForeignGloss(norm.NFKC.String(name))
		}
		if annotated := inlineReading.ReplaceAllString(title, "$2"); annotated != title && kanaOnly.MatchString(annotated) {
			doc.Reading = Fold(annotated)
		} else if match := readingInTitle.FindStringSubmatch(title); match != nil {
			doc.Reading = Fold(match[1])
		}
		doc.Title = readingInTitle.ReplaceAllString(title, "")
		for _, line := range lines {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			line = norm.NFKC.String(line)
			if doc.Reading == "" {
				reading := strings.TrimLeftFunc(line, func(r rune) bool { return unicode.Is(unicode.Han, r) })
				if kanaOnly.MatchString(reading) {
					doc.Reading = Fold(reading)
				}
			}
			break
		}
		if doc.Reading == "" {
			for _, line := range lines {
				cells := parseCells(line)
				if len(cells) == 2 && slices.Contains([]string{"读音", "読み方", "読み"}, cells[0]) {
					reading := strings.TrimSpace(strings.SplitN(norm.NFKC.String(cells[1]), "(", 2)[0])
					if kanaOnly.MatchString(reading) {
						doc.Reading = Fold(reading)
					}
				}
			}
		}
		if doc.Reading == "" && kanaOnly.MatchString(doc.Title) {
			doc.Reading = Fold(doc.Title)
		}
	} else {
		doc.Kind = "grammar"
		if numberedHeading.MatchString(norm.NFKC.String(title)) {
			title = name
		}
		if levels := levelList.FindAllString(metadata["级别"]+" "+metadata["JLPT"], -1); len(levels) == 1 {
			doc.Level = levels[0]
		}
		names := strings.FieldsFunc(title, func(r rune) bool { return r == '/' || r == '／' })
		if len(names) == 0 {
			names = []string{name}
		}
		doc.Title = strings.TrimSpace(names[0])
		for _, alias := range names[1:] {
			doc.Aliases = append(doc.Aliases, strings.TrimSpace(alias))
		}
	}
	if doc.Kind == "word" {
		for _, raw := range lines {
			if strings.HasPrefix(raw, "#动") {
				for _, tag := range strings.Fields(raw) {
					switch tag {
					case "#一类":
						doc.Traits = append(doc.Traits, "五段动词")
					case "#二类":
						doc.Traits = append(doc.Traits, "一段动词")
					case "#三类":
						doc.Traits = append(doc.Traits, "不规则动词")
					case "#自动", "#自动词":
						doc.Traits = append(doc.Traits, "自动词")
					case "#他动", "#他动词":
						doc.Traits = append(doc.Traits, "他动词")
					}
				}
				break
			}
		}
		if len(parts) > 2 && slices.Contains([]string{"い形容词", "な形容词"}, parts[2]) {
			doc.Traits = append(doc.Traits, parts[2])
		}
	}
	doc.Sections, doc.Examples = parseBody(lines)
	applyReviewedSpelling(&doc)
	if doc.Kind == "grammar" {
		keyParts := []string{Fold(doc.Title)}
		for _, alias := range doc.Aliases {
			keyParts = append(keyParts, Fold(alias))
		}
		slices.Sort(keyParts)
		doc.Key = digest(doc.Kind + "\n" + strings.Join(slices.Compact(keyParts), "\n"))
	} else {
		doc.Key = digest(doc.Kind + "\n" + norm.NFKC.String(doc.Title) + "\n" + doc.Reading)
	}
	return doc, nil
}

func digest(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}

func plain(text string) string {
	text = wikiLink.ReplaceAllStringFunc(text, func(link string) string {
		link = strings.TrimSuffix(strings.TrimPrefix(link, "[["), "]]")
		if target, label, ok := strings.Cut(strings.ReplaceAll(link, `\|`, "|"), "|"); ok && label != "" {
			return label
		} else if ok {
			link = target
		}
		link = strings.SplitN(link, "#", 2)[0]
		return filepath.Base(link)
	})
	text = linkLabel.ReplaceAllString(text, "$1")
	return strings.TrimSpace(strings.NewReplacer("**", "", "__", "", "`", "").Replace(text))
}

func parseCells(line string) []string {
	line = strings.TrimSpace(line)
	if !strings.HasPrefix(line, "|") || !strings.HasSuffix(line, "|") {
		return nil
	}
	line = strings.ReplaceAll(line[1:len(line)-1], `\|`, "\x00")
	cells := strings.Split(line, "|")
	for i, cell := range cells {
		cells[i] = plain(strings.ReplaceAll(cell, "\x00", "|"))
	}
	return cells
}

func parseBody(lines []string) ([]Section, []Example) {
	var sections []Section
	var examples []Example
	seen := map[Example]bool{}
	header := "内容补充"
	section := Section{Title: header}
	flush := func() {
		if len(section.Lines) != 0 || len(section.Rows) != 0 {
			sections = append(sections, section)
		}
		section = Section{Title: header}
	}
	inCode := false
	skip := false
	for i, raw := range lines {
		line := strings.TrimSpace(raw)
		if strings.HasPrefix(line, "```") {
			inCode = !inCode
			continue
		}
		if !inCode && (strings.HasPrefix(line, "# ") || strings.HasPrefix(line, "#动")) {
			continue
		}
		if !inCode && strings.HasPrefix(line, "##") {
			flush()
			header = plain(strings.TrimLeft(line, "# "))
			section.Title = header
			skip = strings.Contains(header, "索引") || strings.Contains(header, "来源") || strings.HasPrefix(header, "自测")
			continue
		}
		if skip || line == "" {
			continue
		}
		if tableSeparator.MatchString(line) {
			continue
		}
		if cells := parseCells(line); !inCode && cells != nil {
			if i+1 < len(lines) && tableSeparator.MatchString(strings.TrimSpace(lines[i+1])) {
				flush()
				section.Headers = cells
			} else if len(cells) == len(section.Headers) {
				section.Rows = append(section.Rows, cells)
			}
			continue
		}
		if len(section.Headers) > 0 {
			flush()
		}
		value := plain(strings.TrimSpace(strings.TrimLeft(line, ">-* ")))
		if strings.HasPrefix(line, "- ") || strings.HasPrefix(line, ">") {
			jp, zh, ok := strings.Cut(value, "／")
			if !ok {
				jp, zh, ok = strings.Cut(value, " / ")
			}
			if ok && containsKana(jp) && strings.ContainsAny(strings.TrimSpace(jp), "。！？!?") && strings.ContainsFunc(zh, func(r rune) bool { return unicode.Is(unicode.Han, r) }) && !containsKana(zh) {
				example := Example{Japanese: strings.TrimSpace(jp), Chinese: strings.TrimSpace(zh)}
				if !seen[example] {
					examples = append(examples, example)
					seen[example] = true
				}
				continue
			}
		}
		if value != "" && !slices.Contains(section.Lines, value) {
			section.Lines = append(section.Lines, value)
		}
	}
	flush()
	return sections, examples
}

func containsKana(text string) bool {
	return strings.ContainsFunc(text, func(r rune) bool { return unicode.In(r, unicode.Hiragana, unicode.Katakana) })
}
