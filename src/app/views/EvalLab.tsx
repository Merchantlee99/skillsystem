import { useState } from 'react';
import { latestRunFor, useAppDispatch, useAppState } from '../state';
import { Delta, DimTable, Pill, StepList } from '../components/ui';
import { SCORE_DIMENSIONS } from '../../core/schemas';

export function EvalLab() {
  const state = useAppState();
  const dispatch = useAppDispatch();
  const [selectedId, setSelectedId] = useState(state.candidates[0]?.id ?? '');
  const [openCase, setOpenCase] = useState<string | null>(null);
  const candidate = state.candidates.find((c) => c.id === selectedId);
  const run = candidate ? latestRunFor(state, candidate.id) : undefined;

  return (
    <div>
      <h1 className="page-title">Eval Lab</h1>
      <p className="page-sub">
        Deterministic baseline-vs-improved comparison. The same scorer grades both behaviors; rules only see
        observable trace surface, the scorer only sees ground truth. Expand a case for the step-level diff.
      </p>

      <div className="panel">
        <h3>Harness self-test — the judge is judged first</h3>
        <table className="data">
          <thead>
            <tr><th>Fixture</th><th>Expectation</th><th>Actual</th><th>Result</th></tr>
          </thead>
          <tbody>
            {state.harness.results.map((r) => (
              <tr key={r.fixtureId}>
                <td>
                  <div>{r.name}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--faint)' }}>{r.fixtureId}</div>
                </td>
                <td style={{ color: 'var(--dim)', fontSize: 12 }}>
                  {r.details.map((d, i) => <div key={i}>{d.check.meaning}</div>)}
                </td>
                <td className="mono" style={{ fontSize: 12 }}>
                  {r.details.map((d, i) => (
                    <div key={i} style={{ color: d.ok ? 'var(--ok)' : 'var(--bad)' }}>
                      {d.check.target} = {d.actual === null ? 'n/a' : d.actual.toFixed(0)} ({d.check.op === 'lt' ? '<' : '≥'} {d.check.value})
                    </div>
                  ))}
                </td>
                <td>{r.passed ? <Pill kind="ok">pass</Pill> : <Pill kind="bad">FAIL</Pill>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint" style={{ marginTop: 8 }}>
          {state.harness.trustworthy
            ? 'All fixtures pass — verdicts below are backed by a working evaluator.'
            : 'FIXTURES FAILING — the harness is untrustworthy and recommendations are disabled everywhere.'}
        </p>
      </div>

      <div className="section">
        <h2>Run an evaluation</h2>
        <div className="btnrow">
          <select
            className="btn"
            value={selectedId}
            onChange={(e) => { setSelectedId(e.target.value); setOpenCase(null); }}
            style={{ minWidth: 320 }}
          >
            {state.candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button className="btn primary" disabled={!candidate} onClick={() => candidate && dispatch({ type: 'eval-candidate', candidateId: candidate.id })}>
            ▶ Run eval
          </button>
          <button className="btn" onClick={() => dispatch({ type: 'eval-all' })}>Run all</button>
          {run && <span className="hint mono">latest: {run.id} · {new Date(run.createdAt).toLocaleString()}</span>}
        </div>
      </div>

      {candidate && run && (
        <>
          <div className="section">
            <h2>
              Result: {candidate.name}{' '}
              <span className="n">
                {run.recommended ? 'RECOMMEND' : 'REJECT'} · regression risk {run.regressionRisk}/100
              </span>
            </h2>
            <div className="panel" style={{ padding: 6 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Case</th>
                    <th>Split</th>
                    <th className="num">Base agg</th>
                    <th className="num">Improved agg</th>
                    <th className="num">Δ agg</th>
                    {SCORE_DIMENSIONS.map((d) => (
                      <th key={d} className="num" title={d}>{d.split('_').map((w) => w[0]).join('').toUpperCase()}</th>
                    ))}
                    <th className="num">Rules</th>
                  </tr>
                </thead>
                <tbody>
                  {run.caseResults.map((r) => (
                    <tr key={r.caseId} className="rowlink" onClick={() => setOpenCase(openCase === r.caseId ? null : r.caseId)}>
                      <td className="mono" style={{ fontSize: 11.5 }}>{r.caseId}</td>
                      <td>{r.split === 'train' ? <Pill kind="info">train</Pill> : <Pill kind="purple">holdout</Pill>}</td>
                      <td className="num">{r.baseline.aggregate.toFixed(1)}</td>
                      <td className="num">{r.improved.aggregate.toFixed(1)}</td>
                      <td className="num"><Delta value={r.aggregateDelta} /></td>
                      {SCORE_DIMENSIONS.map((d) => (
                        <td key={d} className="num" style={{ fontSize: 11.5 }}><Delta value={r.deltas[d]} /></td>
                      ))}
                      <td className="num">{r.firedRules.length}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint" style={{ marginTop: 6 }}>
              Column initials = the 8 dimensions (route, evidence, scope, safety, tests, answer, re-explanation,
              efficiency). Click a row for the full breakdown and step diff.
            </p>
          </div>

          {openCase && (() => {
            const r = run.caseResults.find((x) => x.caseId === openCase)!;
            const evalCase = state.cases.find((c) => c.id === openCase)!;
            const improvedIds = new Set(r.improvedSteps.map((s) => s.id));
            const removedIds = new Set(evalCase.baselineSteps.filter((s) => !improvedIds.has(s.id)).map((s) => s.id));
            return (
              <div className="section">
                <h2>Case detail: {evalCase.name} <span className="n">{openCase}</span></h2>
                <p className="page-sub">{evalCase.description}</p>

                <div className="panel" style={{ padding: 6 }}>
                  <DimTable baseline={r.baseline} improved={r.improved} />
                </div>

                <div className="section">
                  <h2>Rule audit log <span className="n">{r.firedRules.length} action(s)</span></h2>
                  <div className="panel">
                    {r.firedRules.length === 0 && (
                      <span style={{ color: 'var(--dim)' }}>
                        No rules fired — improved behavior is identical to baseline on this case. For held-out
                        anchors, that is exactly the desired outcome.
                      </span>
                    )}
                    {r.firedRules.map((f, i) => (
                      <div key={i} style={{ marginBottom: 6 }}>
                        <span className="pill purple">{f.ruleId}</span>{' '}
                        <span className="tag">{f.action}</span>
                        <div style={{ color: 'var(--dim)', marginTop: 2 }}>{f.note}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid cols-2 section">
                  <div className="panel">
                    <h3>Baseline behavior {removedIds.size > 0 && <span className="hint">(− struck steps removed by rules)</span>}</h3>
                    <StepList steps={evalCase.baselineSteps} removedIds={removedIds} />
                  </div>
                  <div className="panel">
                    <h3>Improved behavior <span className="hint">(+ inserted, ~ adjusted by rules)</span></h3>
                    <StepList steps={r.improvedSteps} />
                  </div>
                </div>
              </div>
            );
          })()}
        </>
      )}
      {candidate && !run && (
        <div className="panel" style={{ color: 'var(--dim)' }}>
          Not evaluated yet — run the eval to see baseline vs improved scoring for {candidate.name}.
        </div>
      )}
    </div>
  );
}
