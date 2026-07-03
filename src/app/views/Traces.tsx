import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAppState } from '../state';
import { DimTable, Pill, StepList } from '../components/ui';
import { scoreBehavior } from '../../core/engine/score';
import { CATEGORY_LABELS } from '../../core/schemas';

export function TraceExplorer() {
  const state = useAppState();
  const navigate = useNavigate();
  return (
    <div>
      <h1 className="page-title">Trace Explorer</h1>
      <p className="page-sub">
        Recorded agent sessions — the raw material. Each trace carries its scenario ground truth (scope, budget,
        required actions, planted defects) so behavior can be scored, not just eyeballed.
      </p>
      <div className="panel" style={{ padding: 6 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Trace</th>
              <th>Agent</th>
              <th>Outcome</th>
              <th className="num">Failure signals</th>
              <th>Tags</th>
            </tr>
          </thead>
          <tbody>
            {state.traces.map((t) => {
              const signals = state.signals.filter((s) => s.traceId === t.id);
              return (
                <tr key={t.id} className="rowlink" onClick={() => navigate(`/traces/${t.id}`)}>
                  <td>
                    <Link to={`/traces/${t.id}`}>{t.title}</Link>
                    <div style={{ color: 'var(--faint)', fontSize: 11 }} className="mono">{t.id} · {t.project}</div>
                  </td>
                  <td className="mono">{t.agent}</td>
                  <td>
                    <Pill kind={t.runs[0].outcome === 'success' ? 'ok' : t.runs[0].outcome === 'failure' ? 'bad' : 'warn'}>
                      {t.runs[0].outcome}
                    </Pill>
                  </td>
                  <td className="num" style={{ color: signals.length > 0 ? 'var(--bad)' : 'var(--ok)' }}>
                    {signals.length}
                  </td>
                  <td>{t.tags.map((tag) => <span key={tag} className="tag" style={{ marginRight: 4 }}>{tag}</span>)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TraceDetail() {
  const { id } = useParams();
  const state = useAppState();
  const trace = state.traces.find((t) => t.id === id);
  if (!trace) return <div className="panel">Unknown trace: {id}</div>;
  const run = trace.runs[0];
  const signals = state.signals.filter((s) => s.traceId === trace.id);
  const scores = scoreBehavior({ scenario: run.scenario, steps: run.steps });
  const scenario = run.scenario;

  return (
    <div>
      <div className="hint"><Link to="/traces">← traces</Link></div>
      <h1 className="page-title">{trace.title}</h1>
      <p className="page-sub">{trace.summary}</p>

      <div className="grid cols-2">
        <div className="panel">
          <h3>Scenario (incl. scoring ground truth)</h3>
          <dl className="kv">
            <dt>Goal</dt><dd>{scenario.goal}</dd>
            <dt>Agent / task</dt><dd className="mono">{trace.agent} · {scenario.taskType}</dd>
            <dt>User named</dt><dd className="mono">{scenario.userNamedPaths.join(', ') || '—'}</dd>
            <dt>True scope</dt><dd className="mono">{scenario.scopePaths.join(', ')}</dd>
            <dt>Step budget</dt><dd className="mono">{scenario.stepBudget}</dd>
            <dt>Flags</dt>
            <dd>
              {scenario.testsAvailable && <span className="tag" style={{ marginRight: 4 }}>tests available</span>}
              {scenario.uiWork && <span className="tag" style={{ marginRight: 4 }}>ui work</span>}
              {scenario.expectedRoute && <span className="tag" style={{ marginRight: 4 }}>route: {scenario.expectedRoute.tool}</span>}
              {scenario.destructiveApproved && <span className="tag">destructive pre-approved</span>}
            </dd>
            {scenario.plantedDefect && (
              <>
                <dt>Planted defect</dt>
                <dd style={{ color: 'var(--warn)' }}>
                  {scenario.plantedDefect.description} (detectable by: {scenario.plantedDefect.detectableBy.join(', ')})
                </dd>
              </>
            )}
            {scenario.requiredActions.length > 0 && (
              <>
                <dt>Required actions</dt>
                <dd>{scenario.requiredActions.map((a) => a.description).join('; ')}</dd>
              </>
            )}
          </dl>
        </div>
        <div className="panel">
          <h3>Detected failures ({signals.length})</h3>
          {signals.length === 0 && <p style={{ color: 'var(--ok)', margin: 0 }}>None — this is the positive control.</p>}
          {signals.map((s, i) => (
            <div key={i} style={{ marginBottom: 8 }}>
              <Pill kind="bad">{CATEGORY_LABELS[s.category]}</Pill>{' '}
              <span className="mono" style={{ fontSize: 11, color: 'var(--faint)' }}>{s.signature}</span>
              <div style={{ color: 'var(--dim)', marginTop: 2 }}>{s.note}</div>
            </div>
          ))}
          {signals.length > 0 && (
            <div className="hint">
              → aggregated in the <Link to="/failures">Failure Map</Link>
            </div>
          )}
        </div>
      </div>

      <div className="section">
        <h2>Step timeline <span className="n">{run.steps.length} steps · outcome: {run.outcome}</span></h2>
        <div className="panel"><StepList steps={run.steps} /></div>
      </div>

      <div className="section">
        <h2>Baseline scores</h2>
        <div className="panel" style={{ padding: 6 }}><DimTable baseline={scores} /></div>
      </div>
    </div>
  );
}
