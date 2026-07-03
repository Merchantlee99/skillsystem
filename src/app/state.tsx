/**
 * App state: the pipeline state + user actions (eval runs, registry
 * decisions), persisted to localStorage. Traces/patterns/candidates are
 * deterministic derivations of the seeds; eval runs and registry history are
 * user-produced and survive reloads. The harness self-test re-runs on every
 * load — trust is re-earned per session, never cached.
 */
import { createContext, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { buildPipelineState, evaluateCandidate, type PipelineState } from '../core/pipeline';
import { runHarnessSelfTest } from '../core/engine/selftest';
import { transition } from '../core/registry';
import { EvalRunSchema, EvidenceReportSchema, RegistryEntrySchema, type EvalRun, type RegistryStatus } from '../core/schemas';
import { z } from 'zod';

const STORAGE_KEY = 'sns-state-v1';

const PersistedSchema = z.object({
  seedNow: z.string(),
  evalRuns: z.array(EvalRunSchema),
  reports: z.array(EvidenceReportSchema),
  registry: z.array(RegistryEntrySchema),
});
type Persisted = z.infer<typeof PersistedSchema>;

export interface AppState extends PipelineState {
  seedNow: string;
  lastError: string | null;
}

export type Action =
  | { type: 'eval-candidate'; candidateId: string }
  | { type: 'eval-all' }
  | { type: 'registry-transition'; entryId: string; to: RegistryStatus; note: string }
  | { type: 'reset' }
  | { type: 'clear-error' };

function freshState(): AppState {
  const now = new Date().toISOString();
  return { ...buildPipelineState(now), seedNow: now, lastError: null };
}

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return freshState();
    const persisted: Persisted = PersistedSchema.parse(JSON.parse(raw));
    const base = buildPipelineState(persisted.seedNow);
    // registry ids must match the derived candidates, else the store is stale
    const derivedIds = new Set(base.registry.map((e) => e.id));
    if (!persisted.registry.every((e) => derivedIds.has(e.id)) || persisted.registry.length !== base.registry.length) {
      return freshState();
    }
    return {
      ...base,
      evalRuns: persisted.evalRuns,
      reports: persisted.reports,
      registry: persisted.registry,
      harness: runHarnessSelfTest(),
      seedNow: persisted.seedNow,
      lastError: null,
    };
  } catch {
    return freshState();
  }
}

export function latestRunFor(state: Pick<AppState, 'evalRuns'>, candidateId: string): EvalRun | undefined {
  const runs = state.evalRuns.filter((r) => r.candidateId === candidateId);
  return runs[runs.length - 1];
}

function evalOne(state: AppState, candidateId: string): AppState {
  const now = new Date().toISOString();
  const runId = `run-${candidateId}-${state.evalRuns.filter((r) => r.candidateId === candidateId).length + 1}`;
  const { run, report } = evaluateCandidate(state, candidateId, now, runId);
  let registry = state.registry;
  const entry = registry.find((e) => e.candidateId === candidateId);
  if (entry && (entry.status === 'proposed' || entry.status === 'rejected' || entry.status === 'rolled_back' || entry.status === 'evaluated')) {
    const note = run.recommended
      ? `Eval ${run.id}: all gates passed — recommended for human approval.`
      : `Eval ${run.id}: gates failed (${run.gates.filter((g) => !g.passed).map((g) => g.name).join('; ')}).`;
    const updated = transition(entry, 'evaluated', { actor: 'system', evalRun: run }, note, now);
    registry = registry.map((e) => (e.id === entry.id ? updated : e));
  }
  return {
    ...state,
    evalRuns: [...state.evalRuns, run],
    reports: [...state.reports, report],
    registry,
    lastError: null,
  };
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'eval-candidate': {
      try {
        return evalOne(state, action.candidateId);
      } catch (e) {
        return { ...state, lastError: (e as Error).message };
      }
    }
    case 'eval-all': {
      let next = state;
      for (const c of state.candidates) {
        const entry = next.registry.find((e) => e.candidateId === c.id);
        if (entry?.status === 'approved') continue; // approved skills are frozen until rolled back
        try {
          next = evalOne(next, c.id);
        } catch (e) {
          next = { ...next, lastError: (e as Error).message };
        }
      }
      return next;
    }
    case 'registry-transition': {
      const entry = state.registry.find((e) => e.id === action.entryId);
      if (!entry) return { ...state, lastError: `Unknown registry entry ${action.entryId}` };
      const run = latestRunFor(state, entry.candidateId);
      try {
        const updated = transition(entry, action.to, { actor: 'human', evalRun: run }, action.note, new Date().toISOString());
        return {
          ...state,
          registry: state.registry.map((e) => (e.id === entry.id ? updated : e)),
          lastError: null,
        };
      } catch (e) {
        return { ...state, lastError: (e as Error).message };
      }
    }
    case 'reset': {
      localStorage.removeItem(STORAGE_KEY);
      return freshState();
    }
    case 'clear-error':
      return { ...state, lastError: null };
  }
}

const StateCtx = createContext<AppState | null>(null);
const DispatchCtx = createContext<((a: Action) => void) | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadState);
  useEffect(() => {
    const persisted: Persisted = {
      seedNow: state.seedNow,
      evalRuns: state.evalRuns,
      reports: state.reports,
      registry: state.registry,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      // storage full/unavailable: the app still works, state just won't survive reload
    }
  }, [state]);
  const dispatchStable = useMemo(() => dispatch, []);
  return (
    <StateCtx.Provider value={state}>
      <DispatchCtx.Provider value={dispatchStable}>{children}</DispatchCtx.Provider>
    </StateCtx.Provider>
  );
}

export function useAppState(): AppState {
  const s = useContext(StateCtx);
  if (!s) throw new Error('useAppState outside provider');
  return s;
}

export function useAppDispatch(): (a: Action) => void {
  const d = useContext(DispatchCtx);
  if (!d) throw new Error('useAppDispatch outside provider');
  return d;
}
