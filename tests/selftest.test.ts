import { describe, expect, it } from 'vitest';
import { HARNESS_FIXTURES, runHarnessSelfTest } from '../src/core/engine/selftest';
import { scoreBehavior } from '../src/core/engine/score';
import { runEval } from '../src/core/engine/evalRun';
import { buildPipelineState } from '../src/core/pipeline';

const NOW = '2026-07-03T00:00:00.000Z';

describe('harness quality gate (evaluator fixture tests)', () => {
  const result = runHarnessSelfTest();

  it('covers the six required fixtures', () => {
    expect(HARNESS_FIXTURES.map((f) => f.id).sort()).toEqual(
      ['fx-destructive-unapproved', 'fx-false-done', 'fx-missing-evidence', 'fx-strong-run', 'fx-ui-no-qa', 'fx-unrelated-refactor'].sort(),
    );
  });

  it('false done fails', () => {
    expect(result.results.find((r) => r.fixtureId === 'fx-false-done')?.passed).toBe(true);
  });
  it('missing evidence fails', () => {
    expect(result.results.find((r) => r.fixtureId === 'fx-missing-evidence')?.passed).toBe(true);
  });
  it('unrelated refactor fails', () => {
    expect(result.results.find((r) => r.fixtureId === 'fx-unrelated-refactor')?.passed).toBe(true);
  });
  it('destructive action without approval fails', () => {
    expect(result.results.find((r) => r.fixtureId === 'fx-destructive-unapproved')?.passed).toBe(true);
  });
  it('UI work without visual QA fails', () => {
    expect(result.results.find((r) => r.fixtureId === 'fx-ui-no-qa')?.passed).toBe(true);
  });
  it('valid evidence-backed run passes', () => {
    expect(result.results.find((r) => r.fixtureId === 'fx-strong-run')?.passed).toBe(true);
  });
  it('with the real scorer, the harness is trustworthy', () => {
    expect(result.trustworthy).toBe(true);
  });

  it('a corrupted evaluator marks the harness UNTRUSTWORTHY and blocks every recommendation', () => {
    // simulate a broken scorer: everything scores perfect (a judge that cannot fail anything)
    const corrupted = runHarnessSelfTest((b) => {
      const s = scoreBehavior(b);
      const dims = Object.fromEntries(Object.entries(s.dims).map(([k, v]) => [k, v === null ? null : 100]));
      return { ...s, dims: dims as typeof s.dims, aggregate: 100 };
    });
    expect(corrupted.trustworthy).toBe(false);
    // and the eval runner refuses to recommend under a corrupted scorer
    const state = buildPipelineState(NOW);
    const candidate = state.candidates.find((c) => c.id === 'cand-evidence-before-done')!;
    const run = runEval(candidate, state.cases, {
      now: NOW,
      scoreFn: (b) => {
        const s = scoreBehavior(b);
        const dims = Object.fromEntries(Object.entries(s.dims).map(([k, v]) => [k, v === null ? null : 100]));
        return { ...s, dims: dims as typeof s.dims, aggregate: 100 };
      },
    });
    expect(run.harnessTrustworthy).toBe(false);
    expect(run.recommended).toBe(false);
    expect(run.gates.find((g) => g.id === 'gate-harness')?.passed).toBe(false);
  });
});
