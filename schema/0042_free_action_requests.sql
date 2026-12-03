CREATE TABLE IF NOT EXISTS free_action_requests (
  id TEXT PRIMARY KEY,
  character_id TEXT NOT NULL REFERENCES characters(id),
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  client_request_id TEXT NOT NULL,
  declaration TEXT NOT NULL,
  context_json TEXT NOT NULL DEFAULT 'null',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','RESOLVED','REJECTED','CANCELLED')),
  narrative TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by_user_id TEXT REFERENCES users(id),
  UNIQUE(character_id,client_request_id)
);
CREATE INDEX IF NOT EXISTS idx_free_action_queue ON free_action_requests(status,created_at);
