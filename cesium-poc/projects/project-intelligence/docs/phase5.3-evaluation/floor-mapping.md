# Floor naming across models: "Level 2" vs `Level_02` vs `02_Kerros` (Riverside · VTT)

Investigated 8 Dec 2026 from the converted model indexes and the knowledge validation queue. Nothing was confirmed, validated or changed.

## What the models say

IFC storey names and elevations, exactly as authored in each converted model:

| Elevation (m) | ARK (Architecture) | ELE (Electrical) | HVAC | STRUC (Structural) |
|---|---|---|---|---|
| 0.00 | Sea Level | Merenpinta | Merenpinta | Unknown |
| 51.00 | Foundation | — | — | — |
| 51.70 | Basement | 00_Kellari | 00_Kellari | — |
| 55.50 | Level_01 | 01_Kerros | 01_Kerros | — |
| 58.90 | Level_02a_Parking | — | — | — |
| 59.70 | Level_02 | 02_Kerros | 02_Kerros | — |
| 63.65 | Level_03 | 03_Kerros | 03_Kerros | — |
| 67.60 | Level_04 | 04_Kerros | 04_Kerros | — |
| 71.92 | Level_05 | 05_Kerros | 05_Kerros | — |
| 75.92 | — | — | Vesikatto | — |
| 77.89 | Roof | — | — | — |

The models name the same floors differently. "Kerros" is Finnish for storey, and "Kellari" means basement.

The elevations of each named floor agree exactly across ARK, ELE and HVAC, to the centimetre. STRUC has a single storey, "Unknown" at 0 m, so none of its elements can be placed on a floor by storey.

## Existing mapping proposals

The knowledge validation queue holds five floor aliases, all **proposed** and none validated:

| Document term | Register term | Records | Models checked by the alias screen |
|---|---|---|---|
| Level 1 | Level_01 | DEL-011…015 | ARK only, 55.5 m |
| Level 2 | Level_02 | DEL-021…024, 027, 028 | ARK only, 59.7 m |
| Level 3 | Level_03 | DEL-031, 032, 034 | ARK only, 63.65 m |
| Level 4 | Level_04 | DEL-041, 043, 044 | ARK only, 67.6 m |
| Level 5 | Level_05 | DEL-051…053 | ARK only, 71.92 m |

These aliases connect document wording ("Level 2" in TIDPs) to the register and storey name (`Level_02`). They are a different question from cross-model naming, and they remain unvalidated: Phase 5.3 does not validate, use or display them as confirmed.

Observation (not changed): the alias screen's check looks for a storey named exactly `Level_02`, so it reports "1 model". It does not mention that ELE and HVAC hold `02_Kerros` at the same elevation. Showing that in the knowledge queue would help the person validating the aliases; that would be a small change for a later phase.

## How Ask the Twin resolves a floor now

`resolveStorey` in `server/ask/bimTools.mjs` matches in this order:

1. **Name.** A storey whose name matches the user's words, ignoring case and separators.
2. **Level number.** "Level 2", "level 02", "L2" and "second floor" all read as the level number 2, matched against storey names that start with level / floor / storey / taso / kerros. The basis is stated: *"Level 2" read as the model storey Level_02 (same level number, as the user typed it; not a document alias)*.
3. **Same IFC elevation** (new in 5.3). Another model's storey at the same elevation (±0.02 m) as the storey found in step 1 or 2 joins, per model. The basis is stated: *ELE 02_Kerros (same IFC elevation, not a validated alias)*. This is model evidence, the IFC elevation, not a naming assumption.
4. **Validated alias.** A document alias the project has validated. None is validated today.
5. **Otherwise not resolved.** Each model left over is reported with its storey names, and its elements are **not counted and not highlighted**.

## Effect on answers and on the model

| Question | Before 5.3 | Now |
|---|---|---|
| How many cable trays are on Level 2? | 0 (ARK `Level_02` has no trays); ELE reported as "not resolved" | ELE `02_Kerros` is counted, with the elevation basis stated |
| Show distribution boards on Level 2 | not supported | 8 of 57, highlighted, with the elevation basis stated |
| … on the mezzanine | — | "No storey 'mezzanine' could be matched" plus the storey names; nothing is counted (earlier the whole model was counted) |
| Anything on a STRUC floor | — | STRUC is reported as not covered: "Unknown" storey only |

**Incomplete floor coverage.** Incomplete coverage is reported in three places:
- the answer text ("Not counted: STRUC …");
- the `model_selection` component ("Not covered: …");
- the model legend, which counts only elements that have geometry. The viewer's own report is shown as "N highlighted (viewer confirmed)".

**Unit test.** `tests/ask53.test.mjs` "result sets … never an alias" covers matching by elevation, the stated basis, and a storey that resolves in no model.

## What remains for a person

- **Document aliases.** Validating the five document aliases, Level N → Level_0N, is a knowledge decision in the validation queue. Ask the Twin does not make it.
- **Elevation reliance.** If the project prefers that equal elevations are *not* relied on, the third step can be switched off. It is one branch in `resolveStorey`, and every answer already names the basis it used.
