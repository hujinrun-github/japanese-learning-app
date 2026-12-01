CREATE TABLE lesson_translation_submissions (
    user_id               BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    lesson_id             BIGINT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    sentence_index        INTEGER NOT NULL CHECK (sentence_index >= 0),
    source_text           TEXT NOT NULL,
    reference_translation TEXT NOT NULL,
    answer                TEXT NOT NULL CHECK (char_length(answer) BETWEEN 1 AND 2000),
    assessment            JSONB NOT NULL,
    score                 SMALLINT CHECK (score IN (0, 100)),
    PRIMARY KEY (user_id, lesson_id, sentence_index)
);

CREATE INDEX lesson_translation_submissions_lesson_idx ON lesson_translation_submissions (lesson_id);

-- The snapshots keep answers valid when a lesson is reimported with the same
-- text, and exclude them when the Japanese prompt or Chinese reference changes.
CREATE VIEW lesson_translation_questions AS
SELECT s.lesson_id, s.position AS sentence_index, text.source_text, reference.reference_translation,
       btrim(text.source_text, whitespace.chars) <> '' AND
       btrim(reference.reference_translation, whitespace.chars || '。.!！．') <> '' AS gradable
FROM lesson_sentences s
CROSS JOIN (VALUES (U&' \0009\000a\000b\000c\000d\0085\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000')) AS whitespace(chars)
CROSS JOIN LATERAL (
    SELECT COALESCE(string_agg(token->>'surface', '' ORDER BY ord), '') AS source_text
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.tokens) = 'array' THEN s.tokens ELSE '[]'::jsonb END)
         WITH ORDINALITY AS parts(token, ord)
) AS text
CROSS JOIN LATERAL (SELECT btrim(s.chinese, whitespace.chars) AS reference_translation) AS reference;
