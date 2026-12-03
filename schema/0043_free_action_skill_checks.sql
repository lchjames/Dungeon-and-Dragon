CREATE TABLE IF NOT EXISTS free_action_skill_checks (
  action_id TEXT NOT NULL REFERENCES free_action_requests(id),
  check_id TEXT NOT NULL UNIQUE REFERENCES character_skill_check_log(id),
  linked_by_user_id TEXT NOT NULL REFERENCES users(id),
  linked_at INTEGER NOT NULL,
  PRIMARY KEY(action_id,check_id)
);
