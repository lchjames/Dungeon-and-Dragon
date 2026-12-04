# Phase 3: Free Action Declaration

Player Workspace → select Active Character → 自由行動 → submit natural-language declaration. GM Dashboard → 自由行動 → refresh queue, use existing adjudication tools where applicable, and enter a player-visible narrative to resolve or reject. Player can refresh history or withdraw a still-pending request.

D1 owns immutable declaration, authenticated owner, character, client request ID, optional GM-only runtime context snapshot and terminal decision. An idempotent request ID prevents retry duplicates; terminal status changes only from PENDING. Player access is character-owner scoped. GM-only context is derived from a unique active map position, never accepted from client input. Draft/locked-dead characters cannot submit new actions.

A narrative decision alone **does not** roll dice, consume an Action, spend MP, grant growth, move a character or change the world. GM manually uses existing authoritative controls for these mechanics. No AI may settle an action. This foundation is not full Phase 3 or Phase 4 completion.

## Remaining roadmap
- Phase 3: link existing GM check/audit and story adjudication mechanisms to declarations; define approved action adapters and automatic consequence rules.
- Phase 4: structured interpretation/suggestions with explicit GM review; provider configuration and fail-safe boundaries.
- Phase 5: campaign workflows, scenario/player presentation, GM authoring UX, architecture maintenance.
- Skill growth numbers, ability conversion/effect weights and activation remain pending explicit canonical rules; see FUTURE_UPDATE_BACKLOG and ABILITY_POWER_REFERENCE_AUTHORITY_ALPHA.

## Linked Basic Skill D100 evidence

GM first records a meaningful check with the existing Character Basic Skill D100 authority. In the pending free-action card, choose 「連結正式技能檢定」, select the relevant audit and confirm. Only an audit for that same character, recorded no earlier than the declaration, can be linked. An audit can belong to at most one declaration; the server atomically attaches it only while the declaration is pending, and repeat attachment of the same audit is idempotent. This is evidence linkage, not a second roll, automatic settlement, or growth grant. Closing or withdrawing an action does not undo already-recorded checks. Player views include safe roll results and pending growth eligibility, never private GM reasoning or context. The Player panel also shows the latest 30 formal checks independent of free action linkage.

Remaining: connect other existing adjudication evidence (opposed checks/story outcomes), AI interpretation and campaign-level workflows; no speculative action economy or effect conversion.

### Opposed D100

The same authoritative link accepts the declaring character's own side of an existing opposed D100 audit. The GM picker labels which side is involved and whether the source broke resistance or resistance retained priority on a tie. The player sees only their side's normal check and the shared comparison conclusion explicitly linked by the GM, not the opponent's identity, statistics, raw roll, reasoning or private context. A player on either side can have their own corresponding check linked to their own declaration; no additional roll or growth occurs. Individual pass/fail and opposed comparison remain separate results.

### Existing story execution evidence

For a pending declaration with an unambiguous server-captured scene/map, the GM may pick an already-applied story execution recorded on that exact scene run and map, no earlier than the declaration. The link records the execution ID, event-name snapshot and timestamps in D1; related group declarations may reference the same execution. Failed, older, other-scene and unlocated executions are excluded. Linking is idempotent and the atomic insert refuses new links after the request closes. The GM-only history toggle retains these records after adjudication or withdrawal. Player responses never include story execution IDs, event names, private flags, effects, or position context; the GM writes the player-visible narrative separately. This does not execute any story effect or undo any prior effect.

## Direct GM confirmed Basic Skill D100

The pending queue now offers a direct formal D100 check. GM selects a canonical skill for the declaration's own active, unlocked character, enters a meaningful reason and modifier, then explicitly confirms a server roll. The existing Basic Skill authority records its normal immutable check and any PENDING_BALANCE eligibility; the link is written in the same D1 batch. A pending-state trigger prevents committing a check/link after cancellation or adjudication. One direct check per declaration is idempotent on exact retry; additional checks use the existing formal tools and link controls. No automatic Action/MP consumption or world consequence is implied.

## Direct GM-confirmed opposed D100

GM may choose the declaring character's side, a different active character, both canonical skills, modifiers and a meaningful reason. The shared opposed authority rolls both sides once, records both immutable checks and comparison, and atomically links only the declaring character's side. Exact retry is idempotent and conflicting retry is rejected. Pending-state, role, active-character and death-lock guards apply. The player sees only their own side and comparison, not opponent identity or private notes. No automatic world or resource changes.
