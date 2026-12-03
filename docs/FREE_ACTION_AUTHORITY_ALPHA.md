# Phase 3: Free Action Declaration

Player Workspace → select Active Character → 自由行動 → submit natural-language declaration. GM Dashboard → 自由行動 → refresh queue, use existing adjudication tools where applicable, and enter a player-visible narrative to resolve or reject. Player can refresh history or withdraw a still-pending request.

D1 owns immutable declaration, authenticated owner, character, client request ID, optional GM-only runtime context snapshot and terminal decision. An idempotent request ID prevents retry duplicates; terminal status changes only from PENDING. Player access is character-owner scoped. GM-only context is derived from a unique active map position, never accepted from client input. Draft/locked-dead characters cannot submit new actions.

A narrative decision alone **does not** roll dice, consume an Action, spend MP, grant growth, move a character or change the world. GM manually uses existing authoritative controls for these mechanics. No AI may settle an action. This foundation is not full Phase 3 or Phase 4 completion.

## Remaining roadmap
- Phase 3: link existing GM check/audit and story adjudication mechanisms to declarations; define approved action adapters and automatic consequence rules.
- Phase 4: structured interpretation/suggestions with explicit GM review; provider configuration and fail-safe boundaries.
- Phase 5: campaign workflows, scenario/player presentation, GM authoring UX, architecture maintenance.
- Skill growth numbers, ability conversion/effect weights and activation remain pending explicit canonical rules; see FUTURE_UPDATE_BACKLOG and ABILITY_POWER_REFERENCE_AUTHORITY_ALPHA.
