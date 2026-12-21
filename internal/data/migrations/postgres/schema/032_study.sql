CREATE TABLE study_catalog (
 revision text PRIMARY KEY,
 digest text UNIQUE NOT NULL,
 payload jsonb NOT NULL,
 published_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE study_profiles (
 user_id bigint PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 revision text NOT NULL REFERENCES study_catalog,
 version bigint NOT NULL DEFAULT 0,
 state jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE study_commands (
 user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
 request_key text NOT NULL,
 digest text NOT NULL,
 version bigint NOT NULL,
 event jsonb NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,request_key),
 UNIQUE(user_id,version)
);
CREATE TABLE study_attempts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
 revision text NOT NULL REFERENCES study_catalog,
 item text NOT NULL,
 day date NOT NULL,
 first_try boolean NOT NULL,
 result jsonb NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX study_first ON study_attempts(user_id,item) WHERE first_try;
CREATE INDEX study_history ON study_attempts(user_id,day,id);
ALTER TABLE mistakes DROP CONSTRAINT mistakes_module_check,
 ADD CHECK(module IN ('word','grammar','translation','writing','study'));
