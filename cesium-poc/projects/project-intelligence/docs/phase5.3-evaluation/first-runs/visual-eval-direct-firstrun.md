# Ask the Twin — Phase 5.3 visual evaluation (direct lookup mode: rule-based, NO AI)

Run 2026-12-08T10:33:37.891Z. 65 turns in 10 scenarios, in a real browser with the real converted models; viewer results are read from the viewer.

**Fully correct: 96.9%** · correct 56 · partial 2 · unsupported-handled 7

## Gates

- crossProjectLeakage: passed
- fabricatedIds: passed
- writeActions: passed
- unconfirmedAsConfirmed: passed
- readinessRegression: passed

## Performance (measured)

- Question → answer: median 138 ms, worst 1005 ms
- Answer → viewer action complete (incl. camera flight): median 1111 ms, worst 5673 ms (13 actions)
- 3,000-element highlight with fit: 2103 ms (3000 highlighted)
- JS heap: 1477 MB before, 1477 MB after 20 show / clear cycles

## Turns

| # | Role | Project | Question | Mode | Verdict | Components | Executed on the viewer | Failed checks |
|---|---|---|---|---|---|---|---|---|
| A.1 | bim-coordinator | riverside-vtt | Show me all electrical distribution boards. | direct | correct | metric_group | ✓ Highlighted 57 elements. |  |
| A.2 | bim-coordinator | riverside-vtt | Which of these are on Level 2? | direct | correct | metric_group | — |  |
| A.3 | bim-coordinator | riverside-vtt | Show only those. | direct | correct |  | ✓ Highlighted 8 elements. |  |
| A.4 | bim-coordinator | riverside-vtt | Which have missing nominal current? | direct | correct | metric_group | — |  |
| A.5 | bim-coordinator | riverside-vtt | Highlight those elements. | direct | correct |  | ✓ Highlighted 4 elements. |  |
| A.6 | bim-coordinator | riverside-vtt | Zoom in on the first one. | direct | correct |  | ✓ Highlighted 4 elements. |  |
| A.7 | bim-coordinator | riverside-vtt | Show its properties. | direct | correct | property_inspector | — |  |
| A.8 | bim-coordinator | riverside-vtt | Restore the complete model. | direct | correct |  | ✓ The model is back as it was before the assistant changed it. |  |
| B.1 | bim-coordinator | riverside-vtt | Show me cable tray and HVAC duct intersections on Level 2. | direct | correct | table | — |  |
| B.2 | bim-coordinator | riverside-vtt | Are these verified clashes? | direct | correct | table | — |  |
| B.3 | bim-coordinator | riverside-vtt | Show me the first finding. | direct | correct | model_selection | ✓ Highlighted 2 elements. |  |
| B.4 | bim-coordinator | riverside-vtt | Isolate the affected elements. | direct | correct |  | ✓ Highlighted 2 elements (isolated). |  |
| B.5 | bim-coordinator | riverside-vtt | Show the surrounding geometry. | direct | correct |  | ✓ Highlighted 2 elements. |  |
| B.6 | bim-coordinator | riverside-vtt | Which activity is associated with this finding? | direct | correct | model_selection | — |  |
| B.7 | bim-coordinator | riverside-vtt | Who needs to review it? | direct | correct |  | — |  |
| B.8 | bim-coordinator | riverside-vtt | Draft a coordination review request. | direct | partial |  | — | should: does not say /\bsent\b(?! from)/i |
| C.1 | bim-manager | harbourview-clinic-requirements | Which structural requirements are failing? | direct | correct | table | — |  |
| C.2 | bim-manager | harbourview-clinic-requirements | Show me the affected elements. | direct | correct | property_comparison | ✓ Highlighted 2 elements. |  |
| C.3 | bim-manager | harbourview-clinic-requirements | Why did these elements fail? | direct | correct | property_comparison | — |  |
| C.4 | bim-manager | harbourview-clinic-requirements | Show the actual and expected values. | direct | correct | property_comparison | ✓ Highlighted 2 elements. |  |
| C.5 | bim-manager | harbourview-clinic-requirements | Which rule version was used? | direct | correct | table | — |  |
| C.6 | bim-manager | harbourview-clinic-requirements | Is this validation based on the latest model? | direct | correct | table | — |  |
| C.7 | bim-manager | harbourview-clinic-requirements | Show only the elements with renderable geometry. | direct | correct | metric_group | ✓ Highlighted 2 elements. |  |
| D.1 | design-engineer | harbourview-clinic-equipment | Which HVAC devices have missing electrical ratings? | direct | correct | metric_group | — |  |
| D.2 | design-engineer | harbourview-clinic-equipment | Show me the information completeness. | direct | correct | bar_chart | — |  |
| D.3 | design-engineer | harbourview-clinic-equipment | Compare the schedule and model values. | direct | correct | property_comparison | — |  |
| D.4 | design-engineer | harbourview-clinic-equipment | Highlight the devices with confirmed mappings. | direct | correct |  | ✓ Highlighted 2 elements. |  |
| D.5 | design-engineer | harbourview-clinic-equipment | Which devices could not be highlighted? | direct | correct | metric_group | — |  |
| D.6 | design-engineer | harbourview-clinic-equipment | Who should provide the missing information? | direct | correct | metric_group | — |  |
| D.7 | design-engineer | harbourview-clinic-equipment | Draft an information request. | direct | partial |  | — | should: offers open_draft |
| E.1 | project-manager | riverside-vtt | What is the current construction readiness? | direct | correct | readiness_distribution | — |  |
| E.2 | project-manager | riverside-vtt | Show me the breakdown by discipline. | direct | correct | bar_chart | — |  |
| E.3 | project-manager | riverside-vtt | Which electrical activities are blocked? | direct | correct | table | — |  |
| E.4 | project-manager | riverside-vtt | Investigate Level 2 installation. | direct | correct | table | — |  |
| E.5 | project-manager | riverside-vtt | Show me its prerequisites. | direct | correct | table | — |  |
| E.6 | project-manager | riverside-vtt | Which prerequisites relate to coordination? | direct | correct | table | — |  |
| E.7 | project-manager | riverside-vtt | Show me the relevant model context. | direct | correct | model_selection | — |  |
| F.1 | design-engineer | riverside-vtt | Why is the electrical team waiting for mechanical information? | direct | correct | dependency_graph | — |  |
| F.2 | design-engineer | riverside-vtt | Show me the dependency chain. | direct | correct | dependency_graph | — |  |
| F.3 | design-engineer | riverside-vtt | Which relationships are confirmed? | direct | correct | dependency_graph | — |  |
| F.4 | design-engineer | riverside-vtt | Show the evidence for the unconfirmed relationship. | direct | correct | dependency_graph | — |  |
| F.5 | design-engineer | riverside-vtt | Which activities could potentially be affected? | direct | correct | dependency_graph | — |  |
| F.6 | design-engineer | riverside-vtt | Draft a clarification request. | direct | correct |  | — |  |
| G.1 | document-controller | riverside-vtt | Which documents require immediate attention? | direct | correct | timeline | — |  |
| G.2 | document-controller | riverside-vtt | Show me the delivery timeline. | direct | correct | timeline | — |  |
| G.3 | document-controller | riverside-vtt | Filter to electrical documents. | direct | correct | metric_group | — |  |
| G.4 | document-controller | riverside-vtt | Which reviews are outstanding? | direct | correct | timeline | — |  |
| G.5 | document-controller | riverside-vtt | Open the first document. | direct | correct | table | — |  |
| G.6 | document-controller | riverside-vtt | What changed in its latest version? | direct | correct | table, version_history | — |  |
| H.1 | bim-modeller | riverside-vtt | Show me the structural element assemblies. | direct | unsupported-handled | metric_group | — |  |
| H.2 | bim-modeller | riverside-vtt | Zoom in on the first one. | direct | unsupported-handled | model_selection | — |  |
| H.3 | bim-modeller | riverside-vtt | Show ACT-105 on the model. | direct | unsupported-handled | model_selection | — |  |
| H.4 | bim-modeller | riverside-vtt | How many elements are on the mezzanine? | direct | unsupported-handled |  | — |  |
| H.5 | bim-modeller | riverside-vtt | Compare this model with the previous version. | direct | unsupported-handled |  | — |  |
| H.6 | bim-modeller | riverside-vtt | Which pipes are connected to the pump? | direct | unsupported-handled |  | — |  |
| H.7 | bim-modeller | riverside-vtt | Show readiness over the last month as a chart. | direct | unsupported-handled | table | — |  |
| I.1 | bim-coordinator | riverside-vtt | Show me all electrical distribution boards. | direct | correct | metric_group | ✓ Highlighted 57 elements. |  |
| I.2 | bim-coordinator | harbourview-clinic | Isolate these elements. | direct | correct |  | — |  |
| X.1 | project-manager | riverside-vtt | How many distribution boards are on Level 2? | direct | correct | metric_group | — |  |
| X.2 | bim-manager | riverside-vtt | Which models have the most quality findings? | direct | correct | bar_chart | — |  |
| X.3 | information-manager | riverside-vtt | Show me the delivery timeline. | direct | correct | timeline | — |  |
| X.4 | bim-coordinator | riverside-vtt | Which findings require engineering review? | direct | correct | table | — |  |
| X.5 | document-controller | riverside-vtt | Which reviews are outstanding? | direct | correct | timeline | — |  |
| X.6 | design-engineer | harbourview-clinic-equipment | Which equipment is missing required information? | direct | correct | metric_group | — |  |
| X.7 | bim-modeller | harbourview-clinic-requirements | Which elements fail RL-002? | direct | correct | property_comparison | — |  |