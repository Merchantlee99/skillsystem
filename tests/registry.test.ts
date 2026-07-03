import { describe, expect, it } from 'vitest';
import { canTransition, createRegistryEntry, transition } from '../src/core/registry';
import { buildPipelineState, evaluateCandidate } from '../src/core/pipeline';

const NOW = '2026-07-03T00:00:00.000Z';
const state = buildPipelineState(NOW);
const good = state.candidates.find((c) => c.id === 'cand-evidence-before-done')!;
const bad = state.candidates.find((c) => c.id === 'cand-scope-strict')!;
const goodRun = evaluateCandidate(state, good.id, NOW).run;
const badRun = evaluateCandidate(state, bad.id, NOW).run;

describe('registry transitions', () => {
  it('entries start as proposed with a system history record', () => {
    const entry = createRegistryEntry(good, NOW);
    expect(entry.status).toBe('proposed');
    expect(entry.history).toHaveLength(1);
    expect(entry.history[0].actor).toBe('system');
  });

  it('proposed -> evaluated requires an eval run', () => {
    expect(canTransition('proposed', 'evaluated', { actor: 'system' }).ok).toBe(false);
    expect(canTransition('proposed', 'evaluated', { actor: 'system', evalRun: goodRun }).ok).toBe(true);
  });

  it('approval is human-only and requires a recommending eval run', () => {
    expect(canTransition('evaluated', 'approved', { actor: 'system', evalRun: goodRun }).ok).toBe(false);
    expect(canTransition('evaluated', 'approved', { actor: 'human' }).ok).toBe(false);
    expect(canTransition('evaluated', 'approved', { actor: 'human', evalRun: badRun }).ok).toBe(false);
    expect(canTransition('evaluated', 'approved', { actor: 'human', evalRun: goodRun }).ok).toBe(true);
  });

  it('cannot approve from proposed, cannot roll back what was never approved', () => {
    expect(canTransition('proposed', 'approved', { actor: 'human', evalRun: goodRun }).ok).toBe(false);
    expect(canTransition('evaluated', 'rolled_back', { actor: 'human' }).ok).toBe(false);
    expect(canTransition('rejected', 'approved', { actor: 'human', evalRun: goodRun }).ok).toBe(false);
  });

  it('full lifecycle: proposed -> evaluated -> approved -> rolled_back, all recorded', () => {
    let entry = createRegistryEntry(good, NOW);
    entry = transition(entry, 'evaluated', { actor: 'system', evalRun: goodRun }, 'eval done', NOW);
    entry = transition(entry, 'approved', { actor: 'human', evalRun: goodRun }, 'reviewed the evidence, approving', NOW);
    entry = transition(entry, 'rolled_back', { actor: 'human' }, 'regressed in the field', NOW);
    expect(entry.status).toBe('rolled_back');
    expect(entry.history.map((h) => h.to)).toEqual(['proposed', 'evaluated', 'approved', 'rolled_back']);
    expect(entry.history[2].actor).toBe('human');
  });

  it('rejection path: evaluated -> rejected; re-evaluation is allowed later', () => {
    let entry = createRegistryEntry(bad, NOW);
    entry = transition(entry, 'evaluated', { actor: 'system', evalRun: badRun }, 'gates failed', NOW);
    entry = transition(entry, 'rejected', { actor: 'human' }, 'held-out regression confirmed', NOW);
    expect(entry.status).toBe('rejected');
    expect(canTransition('rejected', 'evaluated', { actor: 'system', evalRun: badRun }).ok).toBe(true);
  });

  it('illegal transitions throw with the guard reason', () => {
    const entry = createRegistryEntry(good, NOW);
    expect(() => transition(entry, 'approved', { actor: 'human', evalRun: goodRun }, 'skip eval', NOW)).toThrow(/Illegal/);
  });

  it('an untrustworthy harness blocks approval even for a "recommended" run', () => {
    const tampered = { ...goodRun, harnessTrustworthy: false };
    expect(canTransition('evaluated', 'approved', { actor: 'human', evalRun: tampered }).ok).toBe(false);
    expect(canTransition('evaluated', 'approved', { actor: 'human', evalRun: tampered }).reason).toMatch(/untrustworthy/i);
  });

  it('install preview is simulation-only and says so', () => {
    const entry = createRegistryEntry(good, NOW);
    expect(entry.installPreviewMd).toMatch(/SIMULATED/);
    expect(entry.installPreviewMd).toMatch(/never modifies real agent config/);
  });
});
