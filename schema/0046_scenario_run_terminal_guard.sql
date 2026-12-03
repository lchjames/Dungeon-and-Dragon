CREATE TRIGGER IF NOT EXISTS trg_scene_run_requires_active_scenario
BEFORE INSERT ON scene_runs WHEN NEW.status='active' AND NOT EXISTS(
  SELECT 1 FROM scenario_runs WHERE id=NEW.scenario_run_id AND status='active'
)
BEGIN SELECT RAISE(ABORT,'SCENARIO_RUN_INACTIVE'); END;
