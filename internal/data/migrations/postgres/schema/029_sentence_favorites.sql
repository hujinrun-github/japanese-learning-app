ALTER TABLE content_favorites
    DROP CONSTRAINT content_favorites_kind_check,
    ADD CONSTRAINT content_favorites_kind_check CHECK (kind IN (
        'grammar', 'lesson', 'lesson_sentence', 'reading_sentence', 'listening', 'listening_sentence',
        'speaking', 'shadowing', 'writing', 'translation', 'note'
    ));

CREATE OR REPLACE VIEW favorite_content AS
SELECT 'word'::text AS kind, id::text AS target_key, COALESCE(NULLIF(kanji_form,''), reading) AS title,
    concat_ws(' · ', NULLIF(reading,''), NULLIF(meaning,'')) AS detail, jlpt_level,
    '/search/words/' || id AS path, NULL::bigint AS owner_id
FROM words
UNION ALL
SELECT 'grammar', id::text, name, meaning, jlpt_level, '/grammar/' || id, NULL FROM grammar_points
UNION ALL
SELECT 'lesson', id::text, title, '', jlpt_level, '/lesson/' || id, NULL FROM lessons
UNION ALL
SELECT 'listening', l.id::text, l.title, '', l.jlpt_level, '/listening/' || l.id, NULL
FROM lessons l WHERE EXISTS (SELECT 1 FROM lesson_sentences s WHERE s.lesson_id = l.id)
UNION ALL
SELECT source.kind, l.id || ':' || s.position,
    COALESCE((SELECT string_agg(token->>'surface', '' ORDER BY ord) FROM jsonb_array_elements(s.tokens) WITH ORDINALITY AS t(token, ord)), l.title),
    concat_ws(' · ', l.title, NULLIF(s.chinese,'')), l.jlpt_level,
    source.path_prefix || l.id || source.sentence_separator || s.position, NULL
FROM lesson_sentences s JOIN lessons l ON l.id = s.lesson_id
CROSS JOIN (VALUES
    ('lesson_sentence', '/lesson/', '#sentence-'),
    ('listening_sentence', '/listening/', '?sentence=')
) AS source(kind, path_prefix, sentence_separator)
UNION ALL
-- The fixed mini reading drill is rendered on the learner home page.
SELECT 'reading_sentence', 'home-mini-reading', 'この本はとてもおもしろくて、一日で全部読み終えました。',
    '这本书非常有趣，我一天就全部看完了。', '', '/#home-mini-reading', NULL
UNION ALL
SELECT 'speaking', id::text, COALESCE(NULLIF(title,''), left(text,100)), left(text,180), jlpt_level, '/speaking?material_id=' || id, NULL
FROM speaking_materials
UNION ALL
SELECT 'shadowing', id::text, title, '', jlpt_level, '/lesson/' || id || '/shadowing', NULL
FROM lessons WHERE shadowing_enabled
UNION ALL
SELECT 'writing', id, title, essay_prompt, jlpt_level, '/writing/practice?topic_id=' || id, NULL FROM writing_topics
UNION ALL
SELECT 'translation', id::text, source_text, '', jlpt_level, '/translation/practice?sentence_id=' || id || '&from=favorites', NULL FROM translation_sentences
UNION ALL
SELECT 'note', id::text, title, left(content,180), '', '/notes/' || id, user_id FROM notes WHERE deleted_at IS NULL;
