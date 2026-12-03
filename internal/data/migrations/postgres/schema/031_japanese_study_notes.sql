CREATE TABLE japanese_study_notes (
    source_key text PRIMARY KEY,
    source_path text NOT NULL,
    content_sha256 text NOT NULL,
    word_id bigint REFERENCES words(id) ON DELETE CASCADE,
    grammar_point_id bigint REFERENCES grammar_points(id) ON DELETE CASCADE,
    document jsonb NOT NULL,
    search_text text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz,
    CHECK (num_nonnulls(word_id, grammar_point_id) = 1)
);

CREATE INDEX japanese_study_notes_words ON japanese_study_notes(word_id) WHERE archived_at IS NULL;
CREATE INDEX japanese_study_notes_grammar ON japanese_study_notes(grammar_point_id) WHERE archived_at IS NULL;

CREATE TABLE japanese_study_sync_runs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    synced_at timestamptz NOT NULL DEFAULT now(),
    report jsonb NOT NULL
);

CREATE TABLE japanese_study_verb_pairs (
    intransitive_id bigint NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    transitive_id bigint NOT NULL REFERENCES words(id) ON DELETE CASCADE,
    example text NOT NULL,
    PRIMARY KEY (intransitive_id, transitive_id),
    CHECK (intransitive_id <> transitive_id)
);
