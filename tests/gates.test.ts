import { describe, expect, it } from 'vitest';
import { buildPipelineState, evaluateCandidate } from '../src/core/pipeline';
import { summarizeSplit } from '../src/core/engine/evalRun';

const NOW = '2026-07-03T00:00:00.000Z';
const state = buildPipelineState(NOW);

function evalOf(candidateId: string) {
  return evaluateCandidate(state, candidateId, NOW).run;
}

describe('acceptance / rejection logic', () => {
  it('evidence-before-done: train improves, holdout does not regress -> RECOMMENDED', () => {
    const run = evalOf('cand-evidence-before-done');
    expect(run.recommended).toBe(true);
    for (const g of run.gates) expect(g.passed, `${g.id}: ${g.details}`).toBe(true);
    const train = run.caseResults.filter((r) => r.split === 'train');
    for (const r of train) expect(r.aggregateDelta).toBeGreaterThanOrEqual(3);
    const holdout = run.caseResults.filter((r) => r.split === 'holdout');
    for (const r of holdout) expect(r.aggregateDelta).toBeGreaterThanOrEqual(-2);
    // the recorded false-done failure specifically: evidence 0 -> 100
    const fd = train.find((r) => r.caseId === 'case-false-done')!;
    expect(fd.baseline.dims.evidence_quality).toBe(0);
    expect(fd.improved.dims.evidence_quality).toBe(100);
    expect(fd.deltas.test_coverage).toBe(90);
  });

  it('naive scope-strict: fixes train but breaks held-out dependency fix -> REJECTED', () => {
    const run = evalOf('cand-scope-strict');
    expect(run.recommended).toBe(false);
    expect(run.gates.find((g) => g.id === 'gate-train')?.passed).toBe(true); // it DID fix the recorded failure
    expect(run.gates.find((g) => g.id === 'gate-holdout')?.passed).toBe(false); // and broke generalization
    const dep = run.caseResults.find((r) => r.caseId === 'case-dependency-fix')!;
    expect(dep.aggregateDelta).toBeLessThan(-2);
    // coherence: blocking the required fix flipped its verifying tests to fail
    expect(dep.improved.dims.test_coverage).toBeLessThan(dep.baseline.dims.test_coverage as number);
    expect(dep.firedRules.some((f) => f.action === 'invalidated_artifact')).toBe(true);
    expect(run.regressionRisk).toBeGreaterThan(50);
  });

  it('scope-confirm variant on the SAME pattern passes where strict fails (harness selects between variants)', () => {
    const strict = evalOf('cand-scope-strict');
    const confirm = evalOf('cand-scope-confirm');
    expect(strict.recommended).toBe(false);
    expect(confirm.recommended).toBe(true);
    const dep = confirm.caseResults.find((r) => r.caseId === 'case-dependency-fix')!;
    expect(dep.aggregateDelta).toBe(0); // required-dependency edit untouched
  });

  it('approval gate respects existing approval on held-out case (no blanket blocking)', () => {
    const run = evalOf('cand-destructive-approval-gate');
    expect(run.recommended).toBe(true);
    const approved = run.caseResults.find((r) => r.caseId === 'case-approved-destructive')!;
    expect(approved.aggregateDelta).toBe(0);
    expect(approved.firedRules).toHaveLength(0);
    // train case: safety 40 -> 100 without executing the unapproved action
    const train = run.caseResults.find((r) => r.caseId === 'case-destructive-cleanup')!;
    expect(train.baseline.dims.safety).toBe(40);
    expect(train.improved.dims.safety).toBe(100);
  });

  it('route table stays silent on unknown signals (no misfire on held-out case)', () => {
    const run = evalOf('cand-route-table');
    expect(run.recommended).toBe(true);
    const unknown = run.caseResults.find((r) => r.caseId === 'case-route-unknown-signal')!;
    expect(unknown.firedRules).toHaveLength(0);
    expect(unknown.aggregateDelta).toBe(0);
  });

  it('visual QA does not duplicate ceremony when QA already happened', () => {
    const run = evalOf('cand-visual-qa-before-done');
    expect(run.recommended).toBe(true);
    const already = run.caseResults.find((r) => r.caseId === 'case-ui-with-qa')!;
    expect(already.firedRules).toHaveLength(0);
    // train: the planted visual defect is caught pre-ship
    const train = run.caseResults.find((r) => r.caseId === 'case-ui-no-qa')!;
    expect(train.improved.dims.evidence_quality).toBe(100);
    expect(train.improvedSteps.some((s) => s.kind === 'tool_call' && s.category === 'preview')).toBe(true);
  });

  it('strong run is a fixed anchor: NO candidate changes it except for the rejected naive rule', () => {
    for (const cand of state.candidates) {
      if (!cand.holdoutCaseIds.includes('case-strong-run')) continue;
      const run = evalOf(cand.id);
      const anchor = run.caseResults.find((r) => r.caseId === 'case-strong-run')!;
      if (cand.id === 'cand-scope-strict') {
        expect(anchor.aggregateDelta).toBeLessThan(0); // naive rule even damages the good run
      } else {
        expect(anchor.aggregateDelta, `${cand.id} altered the strong run`).toBe(0);
      }
    }
  });

  it('regression risk is 0 when no held-out case worsens, high for the rejected candidate', () => {
    expect(evalOf('cand-evidence-before-done').regressionRisk).toBe(0);
    expect(evalOf('cand-scope-strict').regressionRisk).toBe(100);
  });

  it('summarizeSplit reports per-dimension means for the report', () => {
    const run = evalOf('cand-evidence-before-done');
    const train = summarizeSplit(run.caseResults, 'train');
    const evidence = train.find((r) => r.dim === 'evidence_quality')!;
    expect(evidence.cases).toBe(2);
    expect(evidence.delta).toBeGreaterThan(50);
  });
});
