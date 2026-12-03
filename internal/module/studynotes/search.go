package studynotes

import (
	"encoding/json"
	"strings"
)

// SearchSnippet returns original text rather than the folded text stored for matching.
func SearchSnippet(document []byte, query string) (string, error) {
	if len(document) == 0 || Fold(query) == "" {
		return "", nil
	}
	var note Document
	if err := json.Unmarshal(document, &note); err != nil {
		return "", err
	}
	term := Fold(query)
	for _, example := range note.Examples {
		text := example.Japanese + " " + example.Chinese
		if strings.Contains(Fold(text), term) {
			return "例句 · " + text, nil
		}
	}
	for _, section := range note.Sections {
		for _, line := range section.Lines {
			if strings.Contains(Fold(line), term) {
				return section.Title + " · " + line, nil
			}
		}
		for _, row := range section.Rows {
			text := strings.Join(row, " · ")
			if strings.Contains(Fold(text), term) {
				return section.Title + " · " + text, nil
			}
		}
	}
	for _, alias := range note.Aliases {
		if strings.Contains(Fold(alias), term) {
			return alias, nil
		}
	}
	return "", nil
}
