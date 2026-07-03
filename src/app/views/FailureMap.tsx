import { Link } from 'react-router-dom';
import { useAppState } from '../state';
import { CATEGORY_LABELS, FAILURE_CATEGORIES } from '../../core/schemas';

export function FailureMap() {
  const state = useAppState();
  const byCategory = FAILURE_CATEGORIES.map((cat) => {
    const patterns = state.patterns.filter((p) => p.category === cat);
    const occurrences = patterns.reduce((a, p) => a + p.occurrences, 0);
    return { cat, patterns, occurrences };
  });

  return (
    <div>
      <h1 className="page-title">Failure Map</h1>
      <p className="page-sub">
        Failure signals grouped into patterns across all {state.traces.length} traces, classified by the{' '}
        <span className="mono">{state.classifierId}</span> provider (an LLM classifier can implement the same
        interface). Repeated patterns feed the candidate generator.
      </p>

      <div className="grid cols-3" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        {byCategory.map(({ cat, patterns, occurrences }) => (
          <div key={cat} className={`catcell ${occurrences >= 2 ? 'hot' : occurrences === 0 ? 'zero' : ''}`}>
            <span className="cname">{CATEGORY_LABELS[cat]}</span>
            <span className="cnum">{occurrences}</span>
            <span className="hint">{patterns.length} pattern(s)</span>
          </div>
        ))}
      </div>

      <div className="section">
        <h2>Patterns <span className="n">{state.patterns.length}</span></h2>
        <div className="panel" style={{ padding: 6 }}>
          <table className="data">
            <thead>
              <tr>
                <th>Pattern</th>
                <th>Category</th>
                <th className="num">Severity</th>
                <th className="num">Occurrences</th>
                <th>Traces</th>
                <th>Candidate</th>
              </tr>
            </thead>
            <tbody>
              {state.patterns.map((p) => {
                const candidates = state.candidates.filter((c) => c.targetWeakness.patternIds.includes(p.id));
                return (
                  <tr key={p.id}>
                    <td>
                      <div>{p.title}</div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--faint)' }}>{p.signature}</div>
                    </td>
                    <td>{CATEGORY_LABELS[p.category]}</td>
                    <td className="num" style={{ color: p.severity === 3 ? 'var(--bad)' : p.severity === 2 ? 'var(--warn)' : 'var(--dim)' }}>
                      S{p.severity}
                    </td>
                    <td className="num">{p.occurrences}</td>
                    <td>
                      {p.traceIds.map((t) => (
                        <div key={t}><Link to={`/traces/${t}`} className="mono" style={{ fontSize: 11 }}>{t}</Link></div>
                      ))}
                    </td>
                    <td>
                      {candidates.length === 0 ? (
                        <span className="hint">no candidate yet</span>
                      ) : (
                        candidates.map((c) => (
                          <div key={c.id}><Link to={`/candidates/${c.id}`}>{c.name}</Link></div>
                        ))
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ marginTop: 8 }}>
          Patterns without candidates are visible on purpose — the generator only proposes templates it can make
          testable. Hiding uncovered failures would be lying with a dashboard.
        </p>
      </div>
    </div>
  );
}
