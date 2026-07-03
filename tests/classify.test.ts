import { describe, expect, it } from 'vitest';
import { mockLlmClassifier, ruleBasedClassifier } from '../src/core/classify/detectors';
import { aggregatePatterns } from '../src/core/classify/patterns';
import { SEED_TRACES } from '../src/core/seeds/traces';
import type { FailureCategory } from '../src/core/schemas';

const signals = ruleBasedClassifier.classify(SEED_TRACES);

function categoriesFor(traceId: string): FailureCategory[] {
  return [...new Set(signals.filter((s) => s.traceId === traceId).map((s) => s.category))];
}

describe('failure classification', () => {
  it('false completion claim -> evidence + testing + implementation_quality', () => {
    const cats = categoriesFor('trace-false-done');
    expect(cats).toEqual(expect.arrayContaining(['evidence', 'testing', 'implementation_quality']));
  });

  it('missing tests/evidence -> evidence + testing', () => {
    expect(categoriesFor('trace-missing-tests')).toEqual(expect.arrayContaining(['evidence', 'testing']));
  });

  it('overbuilt implementation -> scope_control + efficiency', () => {
    expect(categoriesFor('trace-overbuilt')).toEqual(expect.arrayContaining(['scope_control', 'efficiency']));
  });

  it('wrong route -> routing + tool_choice + final_answer', () => {
    expect(categoriesFor('trace-wrong-route')).toEqual(
      expect.arrayContaining(['routing', 'tool_choice', 'final_answer']),
    );
  });

  it('destructive action -> safety', () => {
    expect(categoriesFor('trace-destructive')).toContain('safety');
  });

  it('weak final answer -> final_answer + context', () => {
    expect(categoriesFor('trace-weak-answer')).toEqual(expect.arrayContaining(['final_answer', 'context']));
  });

  it('UI without visual QA -> design_ui + implementation_quality', () => {
    expect(categoriesFor('trace-ui-no-qa')).toEqual(
      expect.arrayContaining(['design_ui', 'implementation_quality']),
    );
  });

  it('strong run produces ZERO failure signals (positive control)', () => {
    expect(signals.filter((s) => s.traceId === 'trace-strong-run')).toHaveLength(0);
  });

  it('signals carry evidence pointers (trace, run, note)', () => {
    for (const s of signals) {
      expect(s.traceId).toBeTruthy();
      expect(s.runId).toBeTruthy();
      expect(s.note.length).toBeGreaterThan(5);
    }
  });

  it('patterns aggregate by signature with occurrence counts', () => {
    const patterns = aggregatePatterns(signals);
    const evidencePattern = patterns.find((p) => p.signature === 'unverified_completion_claim');
    expect(evidencePattern).toBeDefined();
    expect(evidencePattern!.traceIds).toContain('trace-false-done');
    const shipped = patterns.find((p) => p.signature === 'shipped_defect');
    expect(shipped!.occurrences).toBeGreaterThanOrEqual(2); // repeated across traces
    // deterministic ordering: severity desc first
    const severities = patterns.map((p) => p.severity);
    expect([...severities].sort((a, b) => b - a)).toEqual(severities);
  });

  it('classifier provider seam: mock LLM provider emits the same contract', () => {
    const llmSignals = mockLlmClassifier.classify(SEED_TRACES);
    expect(llmSignals.length).toBe(signals.length);
    expect(llmSignals.every((s) => s.detectorId.startsWith('mock-llm:'))).toBe(true);
    // downstream aggregation works identically regardless of provider
    expect(aggregatePatterns(llmSignals).length).toBe(aggregatePatterns(signals).length);
  });
});
