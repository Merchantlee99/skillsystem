import { Link, useNavigate, useParams } from 'react-router-dom';
import { latestRunFor, useAppDispatch, useAppState } from '../state';
import { Delta, GatesList, Pill, StatusPill } from '../components/ui';
import { CATEGORY_LABELS, DIMENSION_LABELS } from '../../core/schemas';
import { canTransition } from '../../core/registry';

export function CandidateList() {
  const state = useAppState();
  const navigate = useNavigate();
  return (
    <div>
      <h1 className="page-title">Skill Candidates</h1>
      <p className="page-sub">
        Generated from repeated failure patterns by deterministic templates. Every candidate is a serialized,
        executable rule patch with train/held-out cases and concrete acceptance criteria — no vague advice.
      </p>
      <div className="panel" style={{ padding: 6 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Target weakness</th>
              <th className="num">Train / holdout cases</th>
              <th>Latest eval</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {state.candidates.map((c) => {
              const run = latestRunFor(state, c.id);
              const entry = state.registry.find((e) => e.candidateId === c.id);
              return (
                <tr key={c.id} className="rowlink" onClick={() => navigate(`/candidates/${c.id}`)}>
                  <td>
                    <Link to={`/candidates/${c.id}`}>{c.name}</Link>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--faint)' }}>{c.id}</div>
                  </td>
                  <td>{CATEGORY_LABELS[c.targetWeakness.category]}</td>
                  <td className="num">{c.trainCaseIds.length} / {c.holdoutCaseIds.length}</td>
                  <td>
                    {run ? (
                      run.recommended ? <Pill kind="ok">RECOMMEND</Pill> : <Pill kind="bad">REJECT</Pill>
                    ) : (
                      <span className="hint">not evaluated</span>
                    )}
                  </td>
                  <td>{entry && <StatusPill status={entry.status} />}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CandidateDetail() {
  const { id } = useParams();
  const state = useAppState();
  const dispatch = useAppDispatch();
  const candidate = state.candidates.find((c) => c.id === id);
  if (!candidate) return <div className="panel">Unknown candidate: {id}</div>;
  const run = latestRunFor(state, candidate.id);
  const entry = state.registry.find((e) => e.candidateId === candidate.id)!;
  const report = [...state.reports].reverse().find((r) => r.candidateId === candidate.id);

  const approveCheck = canTransition(entry.status, 'approved', { actor: 'human', evalRun: run });
  const rejectCheck = canTransition(entry.status, 'rejected', { actor: 'human', evalRun: run });

  const cases = (ids: string[]) =>
    ids.map((cid) => {
      const c = state.cases.find((x) => x.id === cid)!;
      const result = run?.caseResults.find((r) => r.caseId === cid);
      return (
        <tr key={cid}>
          <td>
            <div className="mono" style={{ fontSize: 11.5 }}>{cid}</div>
            <div style={{ color: 'var(--dim)' }}>{c.name}</div>
          </td>
          <td style={{ color: 'var(--faint)', fontSize: 12 }}>{c.description}</td>
          <td className="num">{result ? result.baseline.aggregate.toFixed(1) : '—'}</td>
          <td className="num">{result ? result.improved.aggregate.toFixed(1) : '—'}</td>
          <td className="num">{result ? <Delta value={result.aggregateDelta} /> : '—'}</td>
        </tr>
      );
    });

  return (
    <div>
      <div className="hint"><Link to="/candidates">← candidates</Link></div>
      <h1 className="page-title">{candidate.name}</h1>
      <p className="page-sub">
        <StatusPill status={entry.status} />{' '}
        {run ? (run.recommended ? <Pill kind="ok">latest eval: RECOMMEND</Pill> : <Pill kind="bad">latest eval: REJECT</Pill>) : <Pill kind="warn">not evaluated yet</Pill>}
        {run && <> {' '}<span className="mono hint">regression risk {run.regressionRisk}/100</span></>}
      </p>

      <div className="grid cols-2">
        <div className="panel">
          <h3>Target weakness</h3>
          <dl className="kv">
            <dt>Category</dt><dd>{CATEGORY_LABELS[candidate.targetWeakness.category]}</dd>
            <dt>Dimensions</dt><dd>{candidate.targetWeakness.dimensions.map((d) => DIMENSION_LABELS[d]).join(', ')}</dd>
            <dt>Patterns</dt>
            <dd>
              {candidate.targetWeakness.patternIds.map((pid) => {
                const p = state.patterns.find((x) => x.id === pid);
                return <div key={pid}><Link to="/failures">{p?.title ?? pid}</Link> <span className="hint">×{p?.occurrences}</span></div>;
              })}
            </dd>
            <dt>Expected change</dt><dd style={{ color: 'var(--dim)' }}>{candidate.expectedChange}</dd>
            <dt>Risk</dt><dd style={{ color: 'var(--warn)' }}>{candidate.risk}</dd>
            <dt>Rollback</dt><dd style={{ color: 'var(--dim)' }}>{candidate.rollbackPlan}</dd>
            <dt>Generated by</dt><dd className="mono">{candidate.generatedBy}</dd>
          </dl>
        </div>
        <div className="panel">
          <h3>Trace evidence ({candidate.traceEvidence.length})</h3>
          <div style={{ maxHeight: 260, overflowY: 'auto' }}>
            {candidate.traceEvidence.map((e, i) => (
              <div key={i} style={{ marginBottom: 6 }}>
                <Link to={`/traces/${e.traceId}`} className="mono" style={{ fontSize: 11.5 }}>{e.traceId}</Link>
                <div style={{ color: 'var(--dim)', fontSize: 12 }}>{e.note}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="section">
        <h2>Proposed patch <span className="n">{candidate.patch.kind}</span></h2>
        <pre className="md">{candidate.patch.instructionMd}</pre>
        <details className="expander">
          <summary>Executable rule spec (what the eval engine runs)</summary>
          <div className="inner">
            <pre className="rules">{JSON.stringify(candidate.patch.rules, null, 2)}</pre>
          </div>
        </details>
      </div>

      <div className="section">
        <h2>Acceptance criteria</h2>
        <div className="panel">
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--dim)' }}>
            {candidate.acceptanceCriteria.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
        </div>
      </div>

      <div className="section">
        <h2>Eval cases</h2>
        <div className="grid cols-2">
          <div className="panel" style={{ padding: 6 }}>
            <h3 style={{ padding: '8px 8px 0' }}>Train — must improve</h3>
            <table className="data">
              <thead><tr><th>Case</th><th>Why it exists</th><th className="num">Base</th><th className="num">Improved</th><th className="num">Δ</th></tr></thead>
              <tbody>{cases(candidate.trainCaseIds)}</tbody>
            </table>
          </div>
          <div className="panel" style={{ padding: 6 }}>
            <h3 style={{ padding: '8px 8px 0' }}>Held-out — must not regress</h3>
            <table className="data">
              <thead><tr><th>Case</th><th>Why it exists</th><th className="num">Base</th><th className="num">Improved</th><th className="num">Δ</th></tr></thead>
              <tbody>{cases(candidate.holdoutCaseIds)}</tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="section">
        <h2>Gates & decision</h2>
        {run ? <GatesList gates={run.gates} /> : (
          <div className="panel" style={{ color: 'var(--dim)' }}>Run the eval to produce gate results.</div>
        )}
        <div className="btnrow" style={{ marginTop: 12 }}>
          <button className="btn primary" onClick={() => dispatch({ type: 'eval-candidate', candidateId: candidate.id })}>
            ▶ {run ? 'Re-run eval' : 'Run eval'}
          </button>
          <button
            className="btn approve"
            disabled={!approveCheck.ok}
            title={approveCheck.ok ? 'Approve this skill (registry state only)' : approveCheck.reason}
            onClick={() => dispatch({ type: 'registry-transition', entryId: entry.id, to: 'approved', note: 'Approved after reviewing eval evidence.' })}
          >
            ✓ Approve (human)
          </button>
          <button
            className="btn danger"
            disabled={!rejectCheck.ok}
            title={rejectCheck.ok ? 'Reject this candidate' : rejectCheck.reason}
            onClick={() => dispatch({ type: 'registry-transition', entryId: entry.id, to: 'rejected', note: 'Rejected by human review.' })}
          >
            ✗ Reject (human)
          </button>
          {!approveCheck.ok && <span className="hint">approve disabled: {approveCheck.reason}</span>}
        </div>
        {report && (
          <p className="hint" style={{ marginTop: 8 }}>
            Evidence report: <Link to={`/reports/${report.id}`}>{report.title}</Link>
          </p>
        )}
      </div>
    </div>
  );
}
