CREATE TABLE wicket_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 endpoint text UNIQUE NOT NULL,
 keys jsonb NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
);
CREATE INDEX wicket_expiry ON wicket_subscriptions(expires_at);
CREATE TABLE wicket_queue (
 subscriber uuid NOT NULL REFERENCES wicket_subscriptions ON DELETE CASCADE,
 match_id text NOT NULL,
 seq bigint NOT NULL,
 attempts integer NOT NULL DEFAULT 0,
 due timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(subscriber, match_id, seq),
 FOREIGN KEY(match_id,seq) REFERENCES balls ON DELETE CASCADE
);
CREATE INDEX wicket_due ON wicket_queue(due);
