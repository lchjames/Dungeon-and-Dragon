CREATE TABLE IF NOT EXISTS free_action_story_links (
  action_id TEXT NOT NULL REFERENCES free_action_requests(id),
  execution_id TEXT NOT NULL,
  event_name_snapshot TEXT NOT NULL,
  execution_created_at INTEGER NOT NULL,
  linked_by_user_id TEXT NOT NULL REFERENCES users(id),
  linked_at INTEGER NOT NULL,
  PRIMARY KEY(action_id,execution_id)
);
