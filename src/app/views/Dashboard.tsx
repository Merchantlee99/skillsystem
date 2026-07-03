import { Link } from 'react-router-dom';
import { latestRunFor, useAppDispatch, useAppState } from '../state';
import { Delta, Pill } from '../components/ui';
import { DIMENSION_LABELS } from '../../core/schemas';
import { summarizeSplit } from '../../core/engine/evalRun';

export function Dashboard() {
  const state = useAppState();
  const dispatch = useAppDispatch();

  const latestRuns = state.candidates
    .map((c) => ({ candidate: c, run: latestRunFor(state, c.id) }))
    .filter((x) => x.run !== undefined);
  const recommended = latestRuns.filter((x) => x.run!.recommended);
  const rejected = latestRuns.filter((x) => !x.run!.recommended);
  const approvedCount = state.registry.filter((e) => e.status === 'approved').length;
  const evaluatedCount = new Set(state.evalRuns.map((r) => r.candidateId)).size;

  // headline before/after: best train-case improvement among recommended candidates
  const headline = recommended
    .flatMap((x) => x.run!.caseResults.filter((c) => c.split === 'train').map((c) => ({ ...c, candidate: x.candidate })))
    .sort((a, b) => b.aggregateDelta - a.aggregateDelta)[0];

  const stages: Array<{ n: number | string; label: string; to: string; cls?: string }> = [
    { n: state.traces.length, label: 'traces', to: '/traces' },
    { n: state.signals.length, label: 'failure signals', to: '/failures' },
    { n: state.patterns.length, label: 'patterns', to: '/failures' },
    { n: state.candidates.length, label: 'skill candidates', to: '/candidates' },
    { n: evaluatedCount, label: 'evaluated', to: '/eval' },
    { n: recommended.length, label: 'recommended', to: '/eval', cls: recommended.length > 0 ? 'good' : '' },
    { n: rejected.length, label: 'rejected by gates', to: '/eval', cls: rejected.length > 0 ? 'bad' : '' },
    { n: approvedCount, label: 'human-approved', to: '/registry', cls: approvedCount > 0 ? 'good' : '' },
    { n: state.reports.length, label: 'evidence reports', to: '/reports' },
  ];

  return (
    <div>
      <h1 className="page-title">Dashboard</h1>
      <p className="page-sub">
        Thesis under test: existing AI agents produce better work when their traces, failures, corrections and
        successful patterns are converted into <strong>validated</strong> skills through an evaluation loop.
        Nothing on this screen is asserted without a scored comparison behind it.
      </p>

      <div className="loop">
        {stages.map((s, i) => (
          <span key={s.label} style={{ display: 'contents' }}>
            {i > 0 && <span className="arrow">→</span>}
            <Link className={`stage ${s.cls ?? ''}`} to={s.to}>
              <div className="n">{s.n}</div>
              <div className="l">{s.label}</div>
            </Link>
          </span>
        ))}
      </div>

      {state.evalRuns.length === 0 ? (
        <div className="section">
          <div className="panel">
            <h3>No evaluations run yet</h3>
            <p style={{ color: 'var(--dim)', margin: '0 0 10px' }}>
              {state.candidates.length} candidates were generated from {state.patterns.length} detected failure
              patterns. Run the eval harness to compare baseline vs skill-improved behavior on train and held-out
              cases — recommendations only exist downstream of passing gates.
            </p>
            <div className="btnrow">
              <button className="btn primary" onClick={() => dispatch({ type: 'eval-all' })}>
                ▶ Evaluate all candidates
              </button>
              <span className="hint">deterministic · runs locally · ~instant</span>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="section">
            <h2>
              Verdicts <span className="n">{recommended.length} recommend · {rejected.length} reject</span>
            </h2>
            <div className="panel" style={{ padding: 6 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Targets</th>
                    <th className="num">Train Δ (target dims)</th>
                    <th className="num">Worst held-out Δ</th>
                    <th className="num">Regression risk</th>
                    <th>Verdict</th>
                    <th>Registry</th>
                  </tr>
                </thead>
                <tbody>
                  {latestRuns.map(({ candidate, run }) => {
                    const train = summarizeSplit(run!.caseResults, 'train');
                    const deltas = candidate.targetWeakness.dimensions
                      .map((d) => train.find((t) => t.dim === d)?.delta)
                      .filter((v): v is number => v !== null && v !== undefined);
                    const meanTarget = deltas.length ? deltas.reduce((a, b) => a + b, 0) / deltas.length : null;
                    const worstHoldout = Math.min(
                      ...run!.caseResults.filter((r) => r.split === 'holdout').map((r) => r.aggregateDelta),
                    );
                    const entry = state.registry.find((e) => e.candidateId === candidate.id);
                    return (
                      <tr key={candidate.id}>
                        <td><Link to={`/candidates/${candidate.id}`}>{candidate.name}</Link></td>
                        <td style={{ color: 'var(--dim)' }}>
                          {candidate.targetWeakness.dimensions.map((d) => DIMENSION_LABELS[d]).join(', ')}
                        </td>
                        <td className="num"><Delta value={meanTarget} /></td>
                        <td className="num"><Delta value={worstHoldout} /></td>
                        <td className="num mono">{run!.regressionRisk}/100</td>
                        <td>{run!.recommended ? <Pill kind="ok">RECOMMEND</Pill> : <Pill kind="bad">REJECT</Pill>}</td>
                        <td>{entry && <span className={`pill ${entry.status}`}>{entry.status}</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {headline && (
            <div className="section">
              <h2>Headline before/after</h2>
              <div className="panel">
                <div className="kv">
                  <dt>Recorded failure</dt>
                  <dd><Link to={`/eval`}>{headline.caseId}</Link> — baseline behavior taken from a real seed trace</dd>
                  <dt>Skill applied</dt>
                  <dd><Link to={`/candidates/${headline.candidate.id}`}>{headline.candidate.name}</Link></dd>
                  <dt>Aggregate score</dt>
                  <dd className="mono">
                    {headline.baseline.aggregate.toFixed(1)} → {headline.improved.aggregate.toFixed(1)}{' '}
                    <Delta value={headline.aggregateDelta} />
                  </dd>
                  <dt>What changed</dt>
                  <dd style={{ color: 'var(--dim)' }}>
                    {headline.firedRules.length} rule action(s): {[...new Set(headline.firedRules.map((f) => f.action))].join(', ')}
                    {' — full step-level diff in the '}<Link to="/eval">Eval Lab</Link>
                  </dd>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <div className="section">
        <h2>System honesty</h2>
        <div className="grid cols-3">
          <div className="panel">
            <h3>Harness self-test</h3>
            <p style={{ color: 'var(--dim)', margin: 0 }}>
              {state.harness.results.filter((r) => r.passed).length}/{state.harness.results.length} evaluator fixtures pass
              {' '}(<Link to="/eval">detail</Link>). If any fixture fails, every verdict on this screen is void.
            </p>
          </div>
          <div className="panel">
            <h3>What "improved" means</h3>
            <p style={{ color: 'var(--dim)', margin: 0 }}>
              The modeled counterfactual "an agent that follows this rule", scored on deterministic fixtures.
              Live-LLM compliance is NOT proven here and every report says so.
            </p>
          </div>
          <div className="panel">
            <h3>Nothing is installed</h3>
            <p style={{ color: 'var(--dim)', margin: 0 }}>
              Approval changes registry state and unlocks a patch preview. This system never writes agent
              config, skills, secrets, or anything outside its own local store.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
