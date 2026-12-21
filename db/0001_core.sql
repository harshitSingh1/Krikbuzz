CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email_normalized text UNIQUE NOT NULL CHECK(email_normalized=lower(trim(email_normalized))),
 name text NOT NULL, password_hash text NOT NULL,
 role text NOT NULL DEFAULT 'fan' CHECK(role IN ('fan','admin')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
 token_digest bytea PRIMARY KEY, user_id uuid NOT NULL REFERENCES users,
 expires_at timestamptz NOT NULL
);
CREATE TABLE matches (
 id text PRIMARY KEY, last_seq bigint NOT NULL DEFAULT 0 CHECK(last_seq BETWEEN 0 AND 9007199254740991),
 cycle integer NOT NULL DEFAULT 1 CHECK(cycle>0),
 innings smallint NOT NULL DEFAULT 1 CHECK(innings IN (1,2)),
 score jsonb NOT NULL DEFAULT '{"runs":0,"wickets":0,"legalBalls":0}',
 next_due_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO matches(id) VALUES ('demo');
CREATE TABLE overs (
 match_id text NOT NULL REFERENCES matches, cycle integer NOT NULL CHECK(cycle>0),
 innings smallint NOT NULL CHECK(innings IN (1,2)), over_no integer NOT NULL CHECK(over_no>0),
 first_seq bigint, last_seq bigint, total integer NOT NULL DEFAULT 0 CHECK(total>=0),
 status text NOT NULL CHECK(status IN ('open','started','closed','cancelled')),
 PRIMARY KEY(match_id,cycle,innings,over_no)
);
CREATE TABLE balls (
 match_id text NOT NULL, seq bigint NOT NULL CHECK(seq BETWEEN 1 AND 9007199254740991),
 cycle integer NOT NULL, innings smallint NOT NULL, over_no integer NOT NULL,
 delivery_in_over integer NOT NULL CHECK(delivery_in_over>0),
 batter_id text NOT NULL, bowler_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('legal','wide','no_ball')),
 legal boolean GENERATED ALWAYS AS (kind='legal') STORED,
 bat_runs smallint NOT NULL CHECK(bat_runs>=0), extras smallint NOT NULL CHECK(extras>=0),
 wicket boolean NOT NULL, score_after jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(match_id,seq), UNIQUE(match_id,cycle,innings,over_no,delivery_in_over),
 FOREIGN KEY(match_id,cycle,innings,over_no) REFERENCES overs
);
CREATE TABLE predictions (
 match_id text NOT NULL, cycle integer NOT NULL, innings smallint NOT NULL, over_no integer NOT NULL,
 user_id uuid NOT NULL REFERENCES users, bucket text NOT NULL CHECK(bucket IN ('0-5','6-10','11+')),
 points smallint CHECK(points IN (0,3,10)), settled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(match_id,cycle,innings,over_no,user_id),
 FOREIGN KEY(match_id,cycle,innings,over_no) REFERENCES overs
);
CREATE TABLE chat (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, match_id text NOT NULL REFERENCES matches,
 user_id uuid NOT NULL REFERENCES users, text text NOT NULL CHECK(length(trim(text)) BETWEEN 1 AND 280),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX chat_recent ON chat(match_id,id DESC);
CREATE TABLE rate_attempts(user_id uuid NOT NULL REFERENCES users, at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX rate_recent ON rate_attempts(user_id,at);
CREATE TABLE jobs (
 kind text NOT NULL CHECK(kind IN ('commentary','summary')), match_id text NOT NULL, seq bigint NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','running','done','failed')),
 attempts integer NOT NULL DEFAULT 0, lease_until timestamptz, available_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(kind,match_id,seq), FOREIGN KEY(match_id,seq) REFERENCES balls
);
CREATE INDEX jobs_due ON jobs(status,available_at);
CREATE TABLE commentary (
 match_id text NOT NULL, seq bigint NOT NULL, line text NOT NULL, model text NOT NULL,
 PRIMARY KEY(match_id,seq), FOREIGN KEY(match_id,seq) REFERENCES balls
);
CREATE TABLE summaries (
 match_id text NOT NULL REFERENCES matches, cycle integer NOT NULL, innings smallint NOT NULL,
 highlights jsonb NOT NULL CHECK(jsonb_typeof(highlights)='array' AND jsonb_array_length(highlights)=3),
 PRIMARY KEY(match_id,cycle,innings)
);
