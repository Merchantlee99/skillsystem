/**
 * The proof loop, end to end:
 *   traces -> classify -> patterns -> candidates -> registry(proposed)
 *   -> [runEval per candidate] -> gates -> recommendation
 *   -> [explicit human approval in the UI] -> evidence report
 *
 * Pure and deterministic given (seeds, now). Used identically by the web app,
 * the headless `npm run evidence` script, and the end-to-end proof test.
 */
import { ruleBasedClassifier, type ClassifierProvider } from './classify/detectors';
import { aggregatePatterns } from './classify/patterns';
import { generateCandidates } from './candidates/generate';
import { runEval } from './engine/evalRun';
import { runHarnessSelfTest, type HarnessSelfTest } from './engine/selftest';
import { createRegistryEntry } from './registry';
import { generateEvidenceReport } from './report';
import { SEED_CASES } from './seeds/cases';
import { SEED_TRACES } from './seeds/traces';
import type {
  EvalCase,
  EvalRun,
  EvidenceReport,
  FailurePattern,
  FailureSignal,
  RegistryEntry,
  SkillCandidate,
  Trace,
} from './schemas';

export interface PipelineState {
  traces: Trace[];
  signals: FailureSignal[];
  patterns: FailurePattern[];
  candidates: SkillCandidate[];
  cases: EvalCase[];
  registry: RegistryEntry[];
  evalRuns: EvalRun[];
  reports: EvidenceReport[];
  harness: HarnessSelfTest;
  classifierId: string;
}

export function buildPipelineState(now: string, classifier: ClassifierProvider = ruleBasedClassifier): PipelineState {
  const traces = SEED_TRACES;
  const signals = classifier.classify(traces);
  const patterns = aggregatePatterns(signals);
  const candidates = generateCandidates(patterns, now);
  const registry = candidates.map((c) => createRegistryEntry(c, now));
  return {
    traces,
    signals,
    patterns,
    candidates,
    cases: SEED_CASES,
    registry,
    evalRuns: [],
    reports: [],
    harness: runHarnessSelfTest(),
    classifierId: classifier.id,
  };
}

/** Run the eval + report for one candidate. Pure: returns new state slices. */
export function evaluateCandidate(
  state: PipelineState,
  candidateId: string,
  now: string,
  runId?: string,
): { run: EvalRun; report: EvidenceReport } {
  const candidate = state.candidates.find((c) => c.id === candidateId);
  if (!candidate) throw new Error(`Unknown candidate: ${candidateId}`);
  const run = runEval(candidate, state.cases, { now, runId });
  const report = generateEvidenceReport(candidate, run, state.patterns, now);
  return { run, report };
}

/** Evaluate every candidate (headless script + "run all" button). */
export function evaluateAll(state: PipelineState, now: string): PipelineState {
  const evalRuns: EvalRun[] = [];
  const reports: EvidenceReport[] = [];
  for (const c of state.candidates) {
    const { run, report } = evaluateCandidate(state, c.id, now, `run-${c.id}`);
    evalRuns.push(run);
    reports.push(report);
  }
  const registry = state.registry.map((entry) => {
    const run = evalRuns.find((r) => r.candidateId === entry.candidateId);
    if (!run || entry.status !== 'proposed') return entry;
    return {
      ...entry,
      status: 'evaluated' as const,
      history: [
        ...entry.history,
        {
          at: now,
          from: 'proposed' as const,
          to: 'evaluated' as const,
          actor: 'system' as const,
          note: run.recommended
            ? `Eval ${run.id}: all gates passed — recommended for human approval.`
            : `Eval ${run.id}: gates failed — not recommendable. ${run.gates.filter((g) => !g.passed).map((g) => g.name).join('; ')}`,
        },
      ],
    };
  });
  return { ...state, evalRuns, reports, registry };
}
