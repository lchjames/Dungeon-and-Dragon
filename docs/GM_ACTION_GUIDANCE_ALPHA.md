# Phase 4 — 人工 GM 行動輔助

GM Dashboard pending free-action card → GM 裁決輔助. Default local rule keyword hints offer canonical candidate skills and clarification questions. They are explicitly non-AI and never roll dice, settle outcomes, change world state, or consume Action/MP. Use existing Basic Skill, Opposed D100, Story, Combat or Ability controls after GM review.

## Optional AI provider

The server-side adapter accepts a configured Workers AI binding `AI` with `run(model, request)`, `DND_GM_AI_ENABLED=true`, and a provider-supported `DND_GM_AI_MODEL`. No provider or billing change is enabled in production by this commit. Deployment owner must choose a supported model, review costs/data processing, and configure the binding and variables. The GM explicitly chooses AI for an individual pending request; only its declaration and static canonical skill vocabulary are sent, not player identifiers, secrets, GM notes or runtime state. A malformed or unavailable response falls back to local hints. The model output is projected into an allowlisted route, canonical skill keys, brief textual interpretation/questions and fixed human-review guidance; it has no tool access or mechanical authority. Model text is rendered as plain text, not markup. No numerical recommendation is authoritative.

## Verification / outstanding

Local HTTP/SQLite exercises GM-only assistance, disabled provider fallback and unchanged declaration status. Mock binding tests verify the configured-provider pathway, request minimization and invalid output handling. Genuine deployed AI inference requires opt-in model/binding configuration. Phase 4 additionally needs GM workflow integration and AI ability-ambiguity support consistent with existing canonical docs.
