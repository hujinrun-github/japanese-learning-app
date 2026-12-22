-- Keep instants, not local calendar days. A learner can change plan time zone.
-- Histories remain authoritative, including imports and corrections by old binaries.
CREATE TABLE practice_events (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('word', 'grammar')),
    item_id BIGINT NOT NULL,
    practiced_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (user_id, kind, item_id, practiced_at)
);

CREATE FUNCTION practice_times(history jsonb, field_name text)
RETURNS SETOF timestamptz LANGUAGE plpgsql STABLE AS $$
DECLARE
    stamp text;
BEGIN
    IF jsonb_typeof(history) = 'array' THEN
        FOR stamp IN SELECT value->>field_name FROM jsonb_array_elements(history)
        LOOP
            IF nullif(stamp, '') IS NOT NULL THEN
                BEGIN
                    RETURN NEXT stamp::timestamptz;
                EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
                    -- A malformed legacy entry has no usable date.
                    CONTINUE;
                END;
            END IF;
        END LOOP;
    END IF;
END
$$;

CREATE FUNCTION sync_practice_events() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_item bigint;
    item bigint;
    history jsonb;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        IF TG_ARGV[0] = 'word' THEN
            old_item := OLD.word_id;
        ELSE
            old_item := OLD.grammar_point_id;
        END IF;
        DELETE FROM practice_events
        WHERE user_id = OLD.user_id AND kind = TG_ARGV[0] AND item_id = old_item;
    END IF;
    IF TG_OP <> 'DELETE' THEN
        IF TG_ARGV[0] = 'word' THEN
            item := NEW.word_id;
            history := NEW.review_history_json;
        ELSE
            item := NEW.grammar_point_id;
            history := NEW.quiz_history_json;
        END IF;
        INSERT INTO practice_events
        SELECT NEW.user_id, TG_ARGV[0], item, stamp FROM practice_times(history, TG_ARGV[1]) stamp
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER sync_word_practice
AFTER INSERT OR DELETE OR UPDATE OF review_history_json, user_id, word_id ON word_records
FOR EACH ROW EXECUTE FUNCTION sync_practice_events('word','reviewed_at');
CREATE TRIGGER sync_grammar_practice
AFTER INSERT OR DELETE OR UPDATE OF quiz_history_json, user_id, grammar_point_id ON grammar_records
FOR EACH ROW EXECUTE FUNCTION sync_practice_events('grammar','attempted_at');

INSERT INTO practice_events
SELECT user_id, 'word', word_id, stamp
FROM word_records CROSS JOIN LATERAL practice_times(review_history_json,'reviewed_at') stamp
ON CONFLICT DO NOTHING;
INSERT INTO practice_events
SELECT user_id, 'grammar', grammar_point_id, stamp
FROM grammar_records CROSS JOIN LATERAL practice_times(quiz_history_json,'attempted_at') stamp
ON CONFLICT DO NOTHING;

CREATE INDEX practice_events_recent ON practice_events(user_id, practiced_at);
ANALYZE practice_events;
