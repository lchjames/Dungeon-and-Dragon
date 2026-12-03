# Phase 5: Scenario Run lifecycle

World Map → Scene Runtime & Positions now lists Scenario Runs, active scene counts and terminal state. The Start Scene Runtime card can create a new run or select an existing active run for the same scenario; the existing start endpoint validates its identity and active state. This is not a new scene transition mechanism.

When all scenes and maps are closed, GM explicitly completes or aborts the run. The new endpoint atomically refuses terminal changes while active scenes/maps remain and cannot reopen or change a terminal run; same terminal decision retries are idempotent. A D1 trigger prevents new active scenes being inserted into a terminal run even if a concurrent start previously read it as active. Legacy map close with completeScenarioRun cannot complete while another scene is active. Existing snapshots/positions and public journal history are retained; no rewards, rules or active scene cancellation are invented.

Terminal run decisions do not close scenes automatically. Use existing runtime/transition and encounter controls to finish the scene first. The historical production live-write gate is unchanged.
