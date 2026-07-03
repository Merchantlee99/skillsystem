import { Link } from 'react-router-dom';
import { latestRunFor, useAppDispatch, useAppState } from '../state';
import { Pill, StatusPill } from '../components/ui';
import { canTransition } from '../../core/registry';

export function RegistryView() {
  const state = useAppState();
  const dispatch = useAppDispatch();

  return (
    <div>
      <h1 className="page-title">Skill Registry</h1>
      <p className="page-sub">
        Lifecycle: proposed → evaluated → approved / rejected, with rollback. Approval is an explicit human act,
        only reachable behind a recommending eval. Installation is <strong>simulated</strong> — approving unlocks
        a patch preview to copy manually; this system never touches real agent config.
      </p>

      {state.registry.map((entry) => {
        const candidate = state.candidates.find((c) => c.id === entry.candidateId)!;
        const run = latestRunFor(state, entry.candidateId);
        const approve = canTransition(entry.status, 'approved', { actor: 'human', evalRun: run });
        const reject = canTransition(entry.status, 'rejected', { actor: 'human', evalRun: run });
        const rollback = canTransition(entry.status, 'rolled_back', { actor: 'human', evalRun: run });
        return (
          <div key={entry.id} className="panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <Link to={`/candidates/${candidate.id}`} style={{ fontWeight: 650, fontSize: 13.5 }}>{candidate.name}</Link>{' '}
                <StatusPill status={entry.status} />{' '}
                {run && (run.recommended ? <Pill kind="ok">eval: recommend</Pill> : <Pill kind="bad">eval: reject</Pill>)}
              </div>
              <div className="btnrow">
                <button
                  className="btn approve" disabled={!approve.ok} title={approve.ok ? 'Approve' : approve.reason}
                  onClick={() => dispatch({ type: 'registry-transition', entryId: entry.id, to: 'approved', note: 'Approved after reviewing eval evidence.' })}
                >✓ Approve</button>
                <button
                  className="btn danger" disabled={!reject.ok} title={reject.ok ? 'Reject' : reject.reason}
                  onClick={() => dispatch({ type: 'registry-transition', entryId: entry.id, to: 'rejected', note: 'Rejected by human review.' })}
                >✗ Reject</button>
                <button
                  className="btn" disabled={!rollback.ok} title={rollback.ok ? 'Roll back' : rollback.reason}
                  onClick={() => dispatch({ type: 'registry-transition', entryId: entry.id, to: 'rolled_back', note: 'Rolled back by human decision.' })}
                >↩ Roll back</button>
              </div>
            </div>

            <div style={{ marginTop: 10 }} className="hint">
              {entry.status === 'proposed' && 'Awaiting evaluation — run it in the Eval Lab or from the candidate page.'}
              {entry.status === 'evaluated' && (run?.recommended
                ? 'Gates passed. A human may now approve.'
                : 'Gates failed — approval is locked. Reject, or revise the candidate and re-evaluate.')}
              {entry.status === 'approved' && 'Approved. Patch preview below is ready for manual adoption.'}
              {entry.status === 'rejected' && 'Rejected. Kept for the record — hiding failures is against policy.'}
              {entry.status === 'rolled_back' && 'Rolled back. Remove the skill text from any agent file it was copied into.'}
            </div>

            {entry.status === 'approved' && (
              <details className="expander" open>
                <summary>Simulated install preview (copy manually — nothing is written for you)</summary>
                <div className="inner"><pre className="md">{entry.installPreviewMd}</pre></div>
              </details>
            )}
            {entry.status !== 'approved' && (
              <details className="expander">
                <summary>Patch preview</summary>
                <div className="inner"><pre className="md">{entry.installPreviewMd}</pre></div>
              </details>
            )}

            <details className="expander">
              <summary>History ({entry.history.length})</summary>
              <div className="inner">
                <table className="data">
                  <thead><tr><th>When</th><th>Transition</th><th>Actor</th><th>Note</th></tr></thead>
                  <tbody>
                    {entry.history.map((h, i) => (
                      <tr key={i}>
                        <td className="mono" style={{ fontSize: 11 }}>{new Date(h.at).toLocaleString()}</td>
                        <td className="mono" style={{ fontSize: 11.5 }}>{h.from ?? '∅'} → {h.to}</td>
                        <td>{h.actor === 'human' ? <Pill kind="info">human</Pill> : <span className="hint">system</span>}</td>
                        <td style={{ color: 'var(--dim)' }}>{h.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        );
      })}
    </div>
  );
}
