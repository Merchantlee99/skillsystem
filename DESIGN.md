# DESIGN.md — AI Skill Neuroplasticity System

The user is a full-stack AI builder auditing whether the eval loop actually
works. Every screen answers one question fast: *what does the evidence say?*
Dense, engineering-grade, zero marketing. Numbers are the interface.

## 1. Tokens

```css
--bg: #0d1117;        /* app background */
--panel: #151b23;     /* cards / panels */
--panel-2: #1b2330;   /* raised rows, table headers */
--border: #2a3240;
--text: #dce3ec;
--dim: #8b96a5;
--faint: #5c6673;
--accent: #4da3ff;    /* links, primary actions */
--ok: #3fb950;        /* pass / improve / approved */
--bad: #f85149;       /* fail / regress / rejected */
--warn: #d29922;      /* caution / rolled_back / adjusted */
--purple: #b083f0;    /* skill / rule identity */
```

## 2. Type

- UI sans: `-apple-system, "Segoe UI", sans-serif` — labels, prose.
- Mono: `ui-monospace, "SF Mono", Menlo, monospace` — ids, numbers, scores,
  markdown, step summaries. Numbers are ALWAYS mono.
- Scale: 11px meta · 12.5px body · 13px table · 15px section · 19px page title.
  Titles weight 650; body 400; no font above 20px anywhere.

## 3. Color rules

- Score 0–100: <50 `--bad`, 50–79 `--warn`, ≥80 `--ok`. Deltas: + green,
  − red, 0 dim. Registry: proposed dim / evaluated blue / approved green /
  rejected red / rolled_back amber.
- Failures are never softened: a failing gate is red text + ✗, full detail
  inline, no collapse-by-default on failures.

## 4. Spacing / layout

- 4px grid. Panel padding 14px. Table cells 6–8px. Section gap 20px.
- Fixed left nav 208px (view + count). Content column max 1240px.
- One screen = one job; drill-down via routes, not modals (except nothing —
  no modals at all).

## 5. Components

Panel · StatusPill · ScoreBar (60px inline bar + mono number) · Delta chip ·
GatesList (✓/✗ + details) · StepList (timeline; kind glyph, tool, target,
artifacts with pass/fail chips; variants: `removed` strike-red, `inserted`
green +, `adjusted` amber ~) · DimTable (8 dimensions with notes) · MdBlock
(raw markdown in mono pre — engineers read markdown).

## 6. Motion

None beyond hover states. Data density beats animation.

## 7. Do / don't

- DO link every number to its origin (case, trace, step, note).
- DO show scorer notes next to scores — unauditable numbers are banned.
- DON'T add hero sections, illustrations, gradients, or empty-state art.
- DON'T hide the rejected candidate or failing gates — they ARE the product.
- DON'T let the UI claim anything the engine didn't compute.
