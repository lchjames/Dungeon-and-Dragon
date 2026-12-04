# Human-GM-first TRPG roadmap acceptance

Status as of the current Phase 3–5 implementation. This is an evidence matrix, not a full-release declaration. The human GM retains final authority; player declarations are not automatic state mutations.

| Scope | Implemented and evidence | Remaining acceptance |
|---|---|---|
| Phase 1 – digital sheet | Character creation, 200-point creation allocation, owned sheet, notes, inventory, progression and GM management. See CANONICAL_CHARACTER_STATUS_RULES and CREATION_SKILL_POINTS_ALPHA; character and inventory regression suites. | Manual browser usability on latest release. |
| Phase 2 – mechanical runtime | D100, opposed checks, attacks, resources, rests, life states, combats, monster and boss instances, runtime movement and encounters. See COMBAT_STATE_ENGINE_MVP, SHARED_OPPOSED_D100_AUTHORITY_ALPHA, WORLD_MAP_STORY_RUNTIME_ALPHA. Actual HTTP/SQLite eight scripted flows in tests/alpha-playable-http.test.mjs. | Separate production Status application gate; progression balance and ability execution below. |
| Phase 3 – free interaction | Player free-form declaration, GM queue, review, cancellation, history, GM-confirmed direct server Basic Skill and opposed D100 with atomic evidence link, rule/evidence links to Basic Skill D100, opposed D100 and executed Story events. tests/alpha-playable-http.test.mjs (free-action). | GM adjudicates unspecified consequences; do not infer automatic results or costs without approved rules. |
| Phase 4 – assisted GM | GM local canonical skill hints, optional bounded model adapter and explicit per-request invocation. tests/gm-action-guidance.test.mjs. | Real model binding/configuration not enabled; provider cost/data processing choice and real invocation validation. |
| Phase 4 – custom ability | Minimal name/target concept, ambiguity clarification, player confirmation and GM review and explicit link to existing manually authored public formal Definition; independent formal Definition/Grant and MP cost authorities; rank index and SPECIAL comparison anchors. tests/ability-concept.test.mjs, ability-authority-contract.test.mjs, ability-power-reference.test.mjs. | Full numerical proposal, player confirmation, GM approval/edit, actual formal ability activation/effect settlement. Canonical absolute output/effect scales, Special qualification, mastery/control caps still missing; concept REVIEWED does not grant an ability. |
| Phase 5 – campaign workflows | Scenario readiness, authored scene transitions, same-run continuation, terminal complete/abort guards, retained player journal; tests/alpha-playable-http.test.mjs. GM sample adventure and player guide verified by tests/playtest-guide.test.mjs. | Latest browser playthrough, remaining workflow gaps as discovered; no automatic rewards or forced closure. |
| Phase 5 – architecture | Canonical dependency initialization for new databases; eight HTTP scripts (object, transition, combat/Boss, resolution, authoring, object state, basic combat) run with fresh SQLite, without preliminary GM reads. | Cloudflare D1 is distinct from SQLite; no claim of fresh production D1 validation or authenticated live writes from CI. |

## Pending canonical decisions

These are not silent defaults. See FUTURE_UPDATE_BACKLOG sections B/C/D/H/K and the linked canonical rules.

- Rank 1–9 absolute damage/healing, range, area, duration, control and total effect budget calibration; index alone is not damage.
- Basic Skill Great Success growth amount, threshold for +1, high-skill curve and level/SP cost rules. Current authority records qualifying events without committing unapproved growth.
- Element and weapon mastery EXP/advancement and control limits, SPECIAL qualification and applicable cost conversion. Do not invent interpolation or multiply complete power budgets.
- Optional AI deployment provider/model choice, estimated cost and permitted input data. Local fallback remains useful without an external model.

Items explicitly designated DEFERRED or ALPHA_TUNING in FUTURE_UPDATE_BACKLOG remain tracked for their agreed stage, not automatically added to the present release.

## Verification boundaries

- Historical production Alpha core integration verified 2026-08-26; evidence in PRODUCTION_ALPHA_LIVE_PLAYTEST. This does not prove changes made later.
- Current normal CI exercises code contracts, local Worker HTTP/SQLite and deployment smoke; it does not substitute for a real browser or authenticated production mutation.
- Separate production Status live-write workflow requires an authorised quiet window and explicit confirm_production_writes. No successful authorised execution recorded; do not mark it verified.
- Re-run normal CI after changes, and preserve the exact successful commit/run ID for each production acceptance.

Loot tables, economy and quest automation are explicitly non-blocking Alpha items in MVP_IMPLEMENTATION_SCOPE_ALPHA §3. The long-term campaign mission includes NPCs and rewards; existing Monster/NPC and GM inventory/EXP controls do not establish a dedicated NPC dialogue or automatic reward subsystem. No reward formula is approved here.
