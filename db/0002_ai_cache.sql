-- Only approved placeholder text and highlight identifiers belong here.
CREATE TABLE ai_cache (
  model text NOT NULL,
  input_key text NOT NULL,
  output jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(model,input_key)
);
ALTER TABLE commentary ADD COLUMN cache_hit boolean NOT NULL DEFAULT false;
ALTER TABLE summaries ADD COLUMN model text, ADD COLUMN cache_hit boolean NOT NULL DEFAULT false;
CREATE INDEX jobs_by_kind_due ON jobs(kind,match_id,available_at,seq)
  WHERE status IN ('pending','running');
