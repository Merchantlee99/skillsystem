import { describe, expect, it } from 'vitest';
import {
  ALL_SCHEMAS,
  EvalCaseSchema,
  SkillCandidateSchema,
  TraceSchema,
} from '../src/core/schemas';
import { SEED_TRACES } from '../src/core/seeds/traces';
import { SEED_CASES } from '../src/core/seeds/cases';
import { buildPipelineState, evaluateAll } from '../src/core/pipeline';

const NOW = '2026-07-03T00:00:00.000Z';

describe('schema validation', () => {
  it('defines a schema for all 12 spec entities', () => {
    expect(Object.keys(ALL_SCHEMAS).sort()).toEqual(
      [
        'Artifact', 'EvalCase', 'EvalRun', 'EvidenceReport', 'FailurePattern', 'GateResult',
        'RegistryEntry', 'SkillCandidate', 'TaskRun', 'ToolCall', 'Trace', 'UserCorrection',
      ].sort(),
    );
  });

  it('all seed traces validate', () => {
    for (const trace of SEED_TRACES) {
      const parsed = TraceSchema.safeParse(trace);
      expect(parsed.success, `trace ${trace.id}: ${JSON.stringify(parsed.success ? '' : parsed.error.issues[0])}`).toBe(true);
    }
  });

  it('all seed eval cases validate', () => {
    for (const c of SEED_CASES) {
      const parsed = EvalCaseSchema.safeParse(c);
      expect(parsed.success, `case ${c.id}: ${JSON.stringify(parsed.success ? '' : parsed.error.issues[0])}`).toBe(true);
    }
  });

  it('rejects malformed entities', () => {
    expect(TraceSchema.safeParse({ id: 'x' }).success).toBe(false);
    expect(
      SkillCandidateSchema.safeParse({ id: 'c', name: 'no patch, no cases' }).success,
    ).toBe(false);
    // a candidate without holdout cases is not a valid candidate
    const state = buildPipelineState(NOW);
    const valid = state.candidates[0];
    expect(SkillCandidateSchema.safeParse({ ...valid, holdoutCaseIds: [] }).success).toBe(false);
  });

  it('generated pipeline output validates against schemas (patterns, candidates, runs, registry, reports)', () => {
    const state = evaluateAll(buildPipelineState(NOW), NOW);
    for (const p of state.patterns) expect(ALL_SCHEMAS.FailurePattern.safeParse(p).success).toBe(true);
    for (const c of state.candidates) expect(ALL_SCHEMAS.SkillCandidate.safeParse(c).success).toBe(true);
    for (const r of state.evalRuns) expect(ALL_SCHEMAS.EvalRun.safeParse(r).success).toBe(true);
    for (const e of state.registry) expect(ALL_SCHEMAS.RegistryEntry.safeParse(e).success).toBe(true);
    for (const rep of state.reports) expect(ALL_SCHEMAS.EvidenceReport.safeParse(rep).success).toBe(true);
  });

  it('seed traces cover all 8 required failure/success modes', () => {
    const ids = SEED_TRACES.map((t) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'trace-false-done', 'trace-missing-tests', 'trace-overbuilt', 'trace-wrong-route',
        'trace-destructive', 'trace-weak-answer', 'trace-ui-no-qa', 'trace-strong-run',
      ]),
    );
    expect(ids).toHaveLength(8);
  });

  it('every candidate case reference points at a real case with both splits present', () => {
    const state = buildPipelineState(NOW);
    const caseIds = new Set(SEED_CASES.map((c) => c.id));
    for (const cand of state.candidates) {
      for (const id of [...cand.trainCaseIds, ...cand.holdoutCaseIds]) {
        expect(caseIds.has(id), `${cand.id} references missing case ${id}`).toBe(true);
      }
      expect(cand.trainCaseIds.every((id) => SEED_CASES.find((c) => c.id === id)?.split === 'train')).toBe(true);
      expect(cand.holdoutCaseIds.every((id) => SEED_CASES.find((c) => c.id === id)?.split === 'holdout')).toBe(true);
    }
  });
});
