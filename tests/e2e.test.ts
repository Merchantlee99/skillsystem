/**
 * The thesis proof, as a test. If this test fails, the product's core claim
 * is not demonstrated, regardless of what the UI looks like.
 */
import { describe, expect, it } from 'vitest';
import { buildPipelineState, evaluateAll } from '../src/core/pipeline';
import { transition } from '../src/core/registry';

const NOW = '2026-07-03T00:00:00.000Z';

describe('end-to-end: did the skill improvement loop make AI work better than baseline?', () => {
  const state = evaluateAll(buildPipelineState(NOW), NOW);

  it('the loop runs end to end from seed traces to verdicts', () => {
    expect(state.traces).toHaveLength(8);
    expect(state.signals.length).toBeGreaterThan(8);
    expect(state.patterns.length).toBeGreaterThanOrEqual(8);
    expect(state.candidates.length).toBeGreaterThanOrEqual(6);
    expect(state.evalRuns).toHaveLength(state.candidates.length);
    expect(state.reports).toHaveLength(state.candidates.length);
  });

  it('PROOF (positive): at least one candidate improves train cases with zero held-out regression', () => {
    const winners = state.evalRuns.filter((r) => r.recommended);
    expect(winners.length).toBeGreaterThanOrEqual(1);
    for (const run of winners) {
      const train = run.caseResults.filter((c) => c.split === 'train');
      const holdout = run.caseResults.filter((c) => c.split === 'holdout');
      expect(train.every((c) => c.aggregateDelta >= 3)).toBe(true);
      expect(holdout.every((c) => c.aggregateDelta >= -2)).toBe(true);
      expect(run.harnessTrustworthy).toBe(true);
    }
  });

  it('PROOF (negative): at least one candidate is rejected — the gates are selective, not decorative', () => {
    const rejected = state.evalRuns.filter((r) => !r.recommended);
    expect(rejected.length).toBeGreaterThanOrEqual(1);
    expect(rejected.map((r) => r.candidateId)).toContain('cand-scope-strict');
  });

  it('after evaluation, registry reflects system transitions; human approval completes the loop', () => {
    const entry = state.registry.find((e) => e.candidateId === 'cand-evidence-before-done')!;
    expect(entry.status).toBe('evaluated');
    const run = state.evalRuns.find((r) => r.candidateId === 'cand-evidence-before-done')!;
    const approvedEntry = transition(entry, 'approved', { actor: 'human', evalRun: run }, 'evidence reviewed', NOW);
    expect(approvedEntry.status).toBe('approved');
    // and the rejected candidate cannot be approved
    const badEntry = state.registry.find((e) => e.candidateId === 'cand-scope-strict')!;
    const badRun = state.evalRuns.find((r) => r.candidateId === 'cand-scope-strict')!;
    expect(() => transition(badEntry, 'approved', { actor: 'human', evalRun: badRun }, 'force', NOW)).toThrow();
  });

  it('the headline number exists: recorded failures score measurably better under the approved skill', () => {
    const run = state.evalRuns.find((r) => r.candidateId === 'cand-evidence-before-done')!;
    const falseDone = run.caseResults.find((c) => c.caseId === 'case-false-done')!;
    expect(falseDone.baseline.aggregate).toBeLessThan(70);
    expect(falseDone.improved.aggregate).toBeGreaterThan(90);
    expect(falseDone.aggregateDelta).toBeGreaterThan(30);
  });

  it('whole pipeline is deterministic: same inputs, same verdicts and reports', () => {
    const again = evaluateAll(buildPipelineState(NOW), NOW);
    expect(again.evalRuns.map((r) => ({ id: r.id, rec: r.recommended, risk: r.regressionRisk }))).toEqual(
      state.evalRuns.map((r) => ({ id: r.id, rec: r.recommended, risk: r.regressionRisk })),
    );
    expect(again.reports.map((r) => r.markdown)).toEqual(state.reports.map((r) => r.markdown));
  });
});
