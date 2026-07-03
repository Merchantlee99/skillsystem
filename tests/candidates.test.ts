import { describe, expect, it } from 'vitest';
import { ruleBasedClassifier } from '../src/core/classify/detectors';
import { aggregatePatterns } from '../src/core/classify/patterns';
import { generateCandidates } from '../src/core/candidates/generate';
import { SEED_TRACES } from '../src/core/seeds/traces';

const NOW = '2026-07-03T00:00:00.000Z';
const patterns = aggregatePatterns(ruleBasedClassifier.classify(SEED_TRACES));
const candidates = generateCandidates(patterns, NOW);

describe('skill candidate generation', () => {
  it('generates candidates for the repeated failure patterns', () => {
    const ids = candidates.map((c) => c.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'cand-evidence-before-done',
        'cand-destructive-approval-gate',
        'cand-visual-qa-before-done',
        'cand-route-table',
        'cand-scope-confirm',
        'cand-scope-strict',
        'cand-final-answer-contract',
      ]),
    );
  });

  it('every candidate carries ALL nine required fields, non-vacuously', () => {
    for (const c of candidates) {
      expect(c.targetWeakness.patternIds.length, `${c.id} target weakness`).toBeGreaterThan(0);
      expect(c.targetWeakness.dimensions.length).toBeGreaterThan(0);
      expect(c.traceEvidence.length, `${c.id} trace evidence`).toBeGreaterThan(0);
      expect(c.patch.instructionMd.length, `${c.id} patch text`).toBeGreaterThan(50);
      expect(c.patch.rules.length, `${c.id} executable rules`).toBeGreaterThan(0);
      expect(c.expectedChange.length, `${c.id} expected change`).toBeGreaterThan(20);
      expect(c.trainCaseIds.length, `${c.id} train cases`).toBeGreaterThan(0);
      expect(c.holdoutCaseIds.length, `${c.id} holdout cases`).toBeGreaterThan(0);
      expect(c.acceptanceCriteria.length, `${c.id} acceptance criteria`).toBeGreaterThanOrEqual(5);
      expect(c.risk.length, `${c.id} risk`).toBeGreaterThan(20);
      expect(c.rollbackPlan.length, `${c.id} rollback`).toBeGreaterThan(20);
    }
  });

  it('candidate evidence points back at the traces that exhibit the failure', () => {
    const evidence = candidates.find((c) => c.id === 'cand-evidence-before-done')!;
    const traceIds = evidence.traceEvidence.map((e) => e.traceId);
    expect(traceIds).toContain('trace-false-done');
    expect(traceIds).toContain('trace-missing-tests');
  });

  it('no patterns -> no candidates (generator does not invent work)', () => {
    expect(generateCandidates([], NOW)).toHaveLength(0);
  });

  it('acceptance criteria are concrete thresholds, not vague advice', () => {
    for (const c of candidates) {
      expect(c.acceptanceCriteria.join(' ')).toMatch(/[+-]?\d/); // contains numbers
    }
  });
});
