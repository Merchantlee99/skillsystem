/**
 * Headless proof run: executes the full pipeline deterministically and writes
 * the evidence reports to reports/. This is the CI-able artifact — if this
 * script's summary cannot answer "did the skill improvement loop make AI work
 * better than baseline?", the product is not done.
 *
 *   npm run evidence
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildPipelineState, evaluateAll } from '../src/core/pipeline';
import { summarizeSplit } from '../src/core/engine/evalRun';
import { DIMENSION_LABELS } from '../src/core/schemas';

const now = new Date().toISOString();
const outDir = join(process.cwd(), 'reports');
mkdirSync(outDir, { recursive: true });

const state = evaluateAll(buildPipelineState(now), now);

if (!state.harness.trustworthy) {
  console.error('HARNESS UNTRUSTWORTHY — fixture self-tests failing. No evidence can be generated.');
  for (const r of state.harness.results.filter((x) => !x.passed)) console.error(`  ✗ ${r.name}`);
  process.exit(1);
}

const lines: string[] = [];
lines.push('# Evidence Summary — AI Skill Neuroplasticity System');
lines.push('');
lines.push(`Generated: ${now} · Classifier: ${state.classifierId} · Harness fixtures: ${state.harness.results.length}/${state.harness.results.length} pass`);
lines.push('');
lines.push(`Seed traces: ${state.traces.length} · Failure signals: ${state.signals.length} · Patterns: ${state.patterns.length} · Candidates: ${state.candidates.length} · Eval cases: ${state.cases.length}`);
lines.push('');
lines.push('## Verdicts');
lines.push('');
lines.push('| Candidate | Target | Train Δ (targeted dims) | Held-out worst Δ agg | Regression risk | Verdict |');
lines.push('|---|---|---|---|---|---|');

let recommended = 0;
let rejected = 0;
for (const run of state.evalRuns) {
  const cand = state.candidates.find((c) => c.id === run.candidateId)!;
  const train = summarizeSplit(run.caseResults, 'train');
  const targetDeltas = cand.targetWeakness.dimensions
    .map((d) => train.find((t) => t.dim === d)?.delta)
    .filter((v): v is number => v !== null && v !== undefined);
  const meanTarget = targetDeltas.length ? (targetDeltas.reduce((a, b) => a + b, 0) / targetDeltas.length).toFixed(1) : '—';
  const worstHoldout = Math.min(...run.caseResults.filter((r) => r.split === 'holdout').map((r) => r.aggregateDelta));
  lines.push(
    `| ${cand.name} | ${cand.targetWeakness.dimensions.map((d) => DIMENSION_LABELS[d]).join(', ')} | +${meanTarget} | ${worstHoldout >= 0 ? '+' : ''}${worstHoldout.toFixed(1)} | ${run.regressionRisk}/100 | ${run.recommended ? '✅ RECOMMEND' : '❌ REJECT'} |`,
  );
  if (run.recommended) recommended += 1;
  else rejected += 1;
}

lines.push('');
lines.push(
  `**Thesis check**: ${recommended} candidate(s) proved a train-case improvement with zero held-out regression (loop makes work better), ` +
    `and ${rejected} candidate(s) were rejected by the gates (the loop is selective, not a rubber stamp).`,
);
lines.push('');
lines.push('## Per-candidate reports');
lines.push('');

for (const report of state.reports) {
  const file = `${report.id}.md`;
  writeFileSync(join(outDir, file), report.markdown);
  const run = state.evalRuns.find((r) => r.id === report.evalRunId)!;
  lines.push(`- [${report.title}](./${file}) — ${run.recommended ? 'RECOMMEND' : 'REJECT'}`);
}

writeFileSync(join(outDir, 'SUMMARY.md'), lines.join('\n') + '\n');

console.log(lines.join('\n'));
console.log(`\nWrote ${state.reports.length} report(s) + SUMMARY.md to ${outDir}`);
if (recommended === 0) {
  console.error('\nPROOF FAILED: no candidate passed the gates — the thesis is not demonstrated.');
  process.exit(1);
}
if (rejected === 0) {
  console.error('\nWARNING: every candidate passed — the gates never rejected anything, which weakens the evidence that they are real.');
  process.exit(1);
}
