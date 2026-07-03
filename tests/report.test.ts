import { describe, expect, it } from 'vitest';
import { buildPipelineState, evaluateCandidate } from '../src/core/pipeline';

const NOW = '2026-07-03T00:00:00.000Z';
const state = buildPipelineState(NOW);

describe('evidence report generation', () => {
  const goodEval = evaluateCandidate(state, 'cand-evidence-before-done', NOW);
  const badEval = evaluateCandidate(state, 'cand-scope-strict', NOW);
  const goodReport = goodEval.report;
  const goodRun = goodEval.run;
  const badReport = badEval.report;

  it('contains every required section', () => {
    for (const section of [
      '## 1. Detected repeated failure',
      '## 2. Proposed improvement',
      '## 3. Train results',
      '## 4. Held-out results',
      '## 5. Metric changes',
      '## 6. Gates & approval recommendation',
      '## 7. Remaining risks & limitations',
    ]) {
      expect(goodReport.markdown).toContain(section);
    }
  });

  it('recommending report states the verdict and cites the numbers', () => {
    expect(goodReport.markdown).toContain('RECOMMEND FOR APPROVAL');
    expect(goodReport.markdown).toContain('case-false-done');
    expect(goodReport.markdown).toMatch(/\+\d+\.\d/); // concrete deltas
    expect(goodReport.markdown).toContain('trace-false-done'); // failure evidence traces back
  });

  it('rejecting report says DO NOT APPROVE with failing gate details', () => {
    expect(badReport.markdown).toContain('DO NOT APPROVE');
    expect(badReport.markdown).toContain('❌');
    expect(badReport.markdown).toContain('case-dependency-fix');
  });

  it('always states what the evidence does NOT show (live-LLM compliance gap)', () => {
    for (const md of [goodReport.markdown, badReport.markdown]) {
      expect(md).toContain('Does not show');
      expect(md).toMatch(/live LLM/i);
    }
  });

  it('is deterministic given the same inputs', () => {
    const again = evaluateCandidate(state, 'cand-evidence-before-done', NOW).report;
    expect(again.markdown).toBe(goodReport.markdown);
  });

  it('links candidate, eval run and report ids coherently', () => {
    expect(goodReport.candidateId).toBe('cand-evidence-before-done');
    expect(goodReport.evalRunId).toBe(goodRun.id);
    expect(goodReport.markdown).toContain(goodRun.id);
  });
});
