package studynotes

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"regexp"
	"strings"
)

type VerbPair struct {
	Intransitive, Transitive Document
	Example                  string
}

func ReadVerbPairs(vault string) ([]VerbPair, error) {
	const path = "单词/动词/用法与辨析/自他动词对照.md"
	root, err := os.OpenRoot(vault)
	if err != nil {
		return nil, fmt.Errorf("open Japanese vault for verb pairs: %w", err)
	}
	defer root.Close()
	raw, err := root.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return []VerbPair{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read verb comparisons: %w", err)
	}
	term := regexp.MustCompile(`^(.+)\(([ぁ-ゖァ-ヺー]+)\)$`)
	var pairs []VerbPair
	for _, line := range strings.Split(string(raw), "\n") {
		cells := parseCells(line)
		if len(cells) != 4 {
			continue
		}
		left, right := term.FindStringSubmatch(normalizedTitle(cells[1])), term.FindStringSubmatch(normalizedTitle(cells[2]))
		if left == nil || right == nil {
			continue
		}
		pairs = append(pairs, VerbPair{
			Intransitive: Document{Kind: "word", POS: "动词", Title: strings.TrimSpace(left[1]), Reading: Fold(left[2])},
			Transitive:   Document{Kind: "word", POS: "动词", Title: strings.TrimSpace(right[1]), Reading: Fold(right[2])},
			Example:      cells[3],
		})
	}
	return pairs, nil
}

func normalizedTitle(value string) string {
	return strings.NewReplacer("（", "(", "）", ")").Replace(value)
}

func syncPairs(ctx context.Context, tx *sql.Tx, catalog catalog, pairs []VerbPair) error {
	if pairs == nil {
		return nil
	}
	var leftIDs, rightIDs []int64
	for _, pair := range pairs {
		left, right := catalog.match(pair.Intransitive), catalog.match(pair.Transitive)
		if len(left) != 1 || len(right) != 1 || left[0] == right[0] {
			continue
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO japanese_study_verb_pairs(intransitive_id,transitive_id,example)
			VALUES($1,$2,$3) ON CONFLICT(intransitive_id,transitive_id) DO UPDATE SET example=excluded.example
			WHERE japanese_study_verb_pairs.example<>excluded.example`, left[0], right[0], pair.Example); err != nil {
			return fmt.Errorf("store Japanese verb pair: %w", err)
		}
		leftIDs, rightIDs = append(leftIDs, left[0]), append(rightIDs, right[0])
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM japanese_study_verb_pairs p WHERE NOT EXISTS (
		SELECT 1 FROM unnest($1::bigint[],$2::bigint[]) AS kept(intransitive,transitive)
		WHERE kept.intransitive=p.intransitive_id AND kept.transitive=p.transitive_id)`, leftIDs, rightIDs); err != nil {
		return fmt.Errorf("remove outdated Japanese verb pairs: %w", err)
	}
	return nil
}
