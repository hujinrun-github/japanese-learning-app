package lesson

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"strings"
)

//go:embed accepted_translations.json
var acceptedTranslationsJSON string

type translationPrompt struct {
	Source    string `json:"source"`
	Reference string `json:"reference"`
}

func loadAcceptedTranslations() (map[translationPrompt][]string, error) {
	var entries []struct {
		translationPrompt
		Answers []string `json:"answers"`
	}
	if err := json.Unmarshal([]byte(acceptedTranslationsJSON), &entries); err != nil {
		return nil, fmt.Errorf("decode accepted lesson translations: %w", err)
	}

	// Match the original and reference together so an edited question cannot
	// inherit alternatives approved for older content.
	accepted := make(map[translationPrompt][]string, len(entries))
	for i, entry := range entries {
		if strings.TrimSpace(entry.Source) == "" || strings.TrimSpace(entry.Reference) == "" || len(entry.Answers) == 0 {
			return nil, fmt.Errorf("accepted lesson translations entry %d has a missing prompt, reference or answer list", i+1)
		}
		if _, duplicate := accepted[entry.translationPrompt]; duplicate {
			return nil, fmt.Errorf("accepted lesson translations entry %d repeats an earlier prompt and reference", i+1)
		}
		for _, answer := range entry.Answers {
			if strings.TrimSpace(answer) == "" {
				return nil, fmt.Errorf("accepted lesson translations entry %d has an empty answer", i+1)
			}
		}
		accepted[entry.translationPrompt] = entry.Answers
	}
	return accepted, nil
}
