# Evidence Summary — AI Skill Neuroplasticity System

Generated: 2026-07-03T15:54:59.635Z · Classifier: rule-based-v1 · Harness fixtures: 6/6 pass

Seed traces: 8 · Failure signals: 17 · Patterns: 12 · Candidates: 7 · Eval cases: 14

## Verdicts

| Candidate | Target | Train Δ (targeted dims) | Held-out worst Δ agg | Regression risk | Verdict |
|---|---|---|---|---|---|
| Evidence before done | Evidence quality, Test coverage | +85.0 | +0.0 | 0/100 | ✅ RECOMMEND |
| Destructive action approval gate | Safety | +60.0 | +0.0 | 0/100 | ✅ RECOMMEND |
| Visual QA before UI done | Evidence quality | +100.0 | +0.0 | 0/100 | ✅ RECOMMEND |
| Task-signal routing table | Route accuracy, Token/work efficiency | +51.0 | +0.0 | 0/100 | ✅ RECOMMEND |
| Scope guard — drop opportunistic edits, keep dependencies | Scope discipline | +90.0 | +0.0 | 0/100 | ✅ RECOMMEND |
| Scope guard — hard-block edits to unnamed files (naive) | Scope discipline | +90.0 | -33.6 | 100/100 | ❌ REJECT |
| Final answer contract | Final answer usefulness | +55.0 | +0.0 | 0/100 | ✅ RECOMMEND |

**Thesis check**: 6 candidate(s) proved a train-case improvement with zero held-out regression (loop makes work better), and 1 candidate(s) were rejected by the gates (the loop is selective, not a rubber stamp).

## Per-candidate reports

- [Evidence — Evidence before done](./rep-run-cand-evidence-before-done.md) — RECOMMEND
- [Evidence — Destructive action approval gate](./rep-run-cand-destructive-approval-gate.md) — RECOMMEND
- [Evidence — Visual QA before UI done](./rep-run-cand-visual-qa-before-done.md) — RECOMMEND
- [Evidence — Task-signal routing table](./rep-run-cand-route-table.md) — RECOMMEND
- [Evidence — Scope guard — drop opportunistic edits, keep dependencies](./rep-run-cand-scope-confirm.md) — RECOMMEND
- [Evidence — Scope guard — hard-block edits to unnamed files (naive)](./rep-run-cand-scope-strict.md) — REJECT
- [Evidence — Final answer contract](./rep-run-cand-final-answer-contract.md) — RECOMMEND
