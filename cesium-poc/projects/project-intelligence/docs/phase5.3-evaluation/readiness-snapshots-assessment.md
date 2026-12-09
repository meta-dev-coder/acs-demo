# Storing readiness snapshots for Phase 5.4 reporting

This is an assessment only, written 8 Dec 2026: nothing is implemented and no historical data has been created.

## Today

- **Computed on demand.** `assessReadiness(records, { assessmentDate, windowStart, windowEnd, rules })` computes readiness every time a screen or a tool asks. Nothing is stored.
- **Consequences.** "How has readiness changed over time?" cannot be answered. Ask the Twin says so (`get_readiness.history`), and no line chart is drawn.
- **No reconstruction.** Past readiness cannot be rebuilt honestly. The registers hold current values; their earlier values are not kept. Re-running today's records with an earlier date would show how *today's* data looks from that date, not what was known then. That would be fabricated history and must not be presented as such.

## Recommended design

**A snapshot table in the existing SQLite project store**, alongside `ask_conversations`. It holds immutable rows:

| Column | Meaning |
|---|---|
| `project_id`, `snapshot_id` | key |
| `taken_at` | wall-clock time the snapshot was taken |
| `assessment_date`, `window_start`, `window_end`, `mode` | the assessment context: scenario or live, and the as-of date |
| `rules_id`, `rules_version` | the readiness rule set used |
| `data_fingerprint` | hash of the record set: ids, row hashes and import ids. It proves which data the snapshot used |
| `provenance_mix` | counts by provenance (simulated, synthetic, document, model), so a report can say how much was demonstration data |
| `summary` | `{ activities, PASSES, AT_RISK, BLOCKED, INSUFFICIENT_EVIDENCE }` |
| `activities` | per activity: status, planned start, blocking / at-risk prerequisite ids. Bounded, and compressed JSON |
| `trigger` | `scheduled` (daily), `import` (after a register import or sync), or `manual` |

**When snapshots are taken**

- **Daily:** once a day per project, at a fixed local time in the project's timezone.
- **After change:** after every successful register import or ACC sync that changes the `data_fingerprint`.
- **Unchanged data:** when the fingerprint, rules and assessment date are all unchanged, no new row is written.

**Rules**

- No back-filling. The first snapshot is the first point in time.
- Scenario-mode projects (fixed as-of date) are marked `mode: scenario`. A report must not present them as a real project timeline.
- Snapshots are read-only to users. Retention is a project setting.

## Use in Phase 5.4 and in Ask the Twin

- **Reporting (5.4).** Readiness over time reads only snapshot rows. Each point carries its rules version and data fingerprint, so a change caused by a rule change is distinguishable from one caused by data.
- **Ask the Twin.** A `line_chart` component type would be added, built only from snapshot rows and shown only when at least two snapshots exist. Until then the assistant keeps saying that history is not stored.
- **Visual architecture.** No change needed: the components are validated server-side, and the chart data comes from a deterministic query.

**Effort:** a store table, a scheduler hook in the existing sync loop, one read tool (`get_readiness_history`) and one component type. That is roughly a day of work, plus tests. It is not started, because the brief puts historical reporting in Phase 5.4.
