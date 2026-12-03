# Ability Power Reference Authority — Alpha

The locked portion of `CUSTOM_ABILITY_SCALING_RULES_ALPHA.md` is now server-derived on Ability Definitions, acquired Ability views and new Definition revision snapshots.

- Rank 1–9: `powerReference.kind = RANK_INDEX`; `powerIndex = 3^(Rank - 1)` (1, 3, 9, 27, 81, 243, 729, 2187, 6561).
- SPECIAL: `kind = SPECIAL_MP_ANCHORS`; no numeric Rank or Power Index is assigned. The stored approved MP cost is compared with the canonical Rank MP references and returns adjacent lower/upper anchors when present, without interpolating a budget.
- Legacy unclassified: `kind = UNCLASSIFIED`; no index or anchors.

The index is a reference for the complete abstract effect budget, not a multiplier for damage, healing or individual effect outputs. Approved MP remains independent. A client-supplied Power Index is never authoritative. No historical revisions are modified and no migration is required.

GM authoring and the library expose the reference; Player acquired abilities show the fixed Rank index. This does not approve any actual effect profile, compute composite output or introduce activation.

## Remaining output / execution authority

The exact conversion weights for damage, healing, control, area, duration, range and repeated outputs, mastery/control capacity thresholds, and the SPECIAL MP-to-output conversion remain unlocked Alpha tuning decisions. The Rank reference is complete; the absolute output/effect scale and execution adapter are not. Do not treat the new index as an output formula or silently activate an Ability.
