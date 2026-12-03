CREATE TABLE IF NOT EXISTS ability_concept_requests (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  client_request_id TEXT NOT NULL,
  name TEXT NOT NULL,
  target_pattern TEXT NOT NULL,
  direction_title TEXT NOT NULL,
  direction_description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','REVIEWED','REJECTED','CANCELLED')),
  review_note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by_user_id TEXT REFERENCES users(id),
  UNIQUE(owner_user_id,client_request_id)
);
CREATE INDEX IF NOT EXISTS idx_ability_concept_queue ON ability_concept_requests(status,created_at);
CREATE TABLE IF NOT EXISTS ability_concept_ai_usage (
  user_id TEXT NOT NULL REFERENCES users(id),
  day_key TEXT NOT NULL,
  requests INTEGER NOT NULL,
  PRIMARY KEY(user_id,day_key)
);
