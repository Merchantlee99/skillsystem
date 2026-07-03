import { HashRouter, NavLink, Route, Routes } from 'react-router-dom';
import { AppStateProvider, useAppDispatch, useAppState } from './state';
import { Dashboard } from './views/Dashboard';
import { TraceDetail, TraceExplorer } from './views/Traces';
import { FailureMap } from './views/FailureMap';
import { CandidateDetail, CandidateList } from './views/Candidates';
import { EvalLab } from './views/EvalLab';
import { RegistryView } from './views/Registry';
import { ReportDetail, ReportList } from './views/Reports';

function Sidebar() {
  const state = useAppState();
  const dispatch = useAppDispatch();
  const recommended = state.evalRuns.filter((r) => r.recommended).map((r) => r.candidateId);
  const links: Array<[string, string, number | string]> = [
    ['/', 'Dashboard', state.harness.trustworthy ? '●' : '✗'],
    ['/traces', 'Trace Explorer', state.traces.length],
    ['/failures', 'Failure Map', state.patterns.length],
    ['/candidates', 'Skill Candidates', state.candidates.length],
    ['/eval', 'Eval Lab', state.evalRuns.length],
    ['/registry', 'Registry', `${state.registry.filter((e) => e.status === 'approved').length}/${state.registry.length}`],
    ['/reports', 'Evidence Reports', state.reports.length],
  ];
  return (
    <nav className="sidebar">
      <div className="brand">
        <div className="t">AI Skill Neuroplasticity</div>
        <div className="s">trace → failure → skill → eval → evidence</div>
      </div>
      {links.map(([to, label, count]) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `navlink${isActive ? ' active' : ''}`}>
          <span>{label}</span>
          <span className="count">{count}</span>
        </NavLink>
      ))}
      <div className="foot">
        <div>
          harness:{' '}
          <span style={{ color: state.harness.trustworthy ? 'var(--ok)' : 'var(--bad)', fontWeight: 600 }}>
            {state.harness.trustworthy ? 'trustworthy' : 'UNTRUSTWORTHY'}
          </span>
        </div>
        <div>classifier: <span className="mono">{state.classifierId}</span></div>
        <div>{new Set(recommended).size} recommended · local-only · no APIs</div>
        <button
          className="btn"
          onClick={() => {
            if (window.confirm('Reset to seed data? All eval runs and registry decisions will be discarded.')) {
              dispatch({ type: 'reset' });
            }
          }}
        >
          Reset to seed
        </button>
      </div>
    </nav>
  );
}

function ErrorToast() {
  const state = useAppState();
  const dispatch = useAppDispatch();
  if (!state.lastError) return null;
  return (
    <div className="error-toast" role="alert">
      {state.lastError}
      <button className="btn" onClick={() => dispatch({ type: 'clear-error' })}>dismiss</button>
    </div>
  );
}

function Shell() {
  const state = useAppState();
  return (
    <div className="layout">
      <Sidebar />
      <main className="content">
        {!state.harness.trustworthy && (
          <div className="banner bad">
            <strong>HARNESS UNTRUSTWORTHY.</strong> One or more evaluator fixture tests are failing — see Eval Lab.
            No recommendation or approval can be issued while the judge itself is broken.
          </div>
        )}
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/traces" element={<TraceExplorer />} />
          <Route path="/traces/:id" element={<TraceDetail />} />
          <Route path="/failures" element={<FailureMap />} />
          <Route path="/candidates" element={<CandidateList />} />
          <Route path="/candidates/:id" element={<CandidateDetail />} />
          <Route path="/eval" element={<EvalLab />} />
          <Route path="/registry" element={<RegistryView />} />
          <Route path="/reports" element={<ReportList />} />
          <Route path="/reports/:id" element={<ReportDetail />} />
        </Routes>
        <ErrorToast />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AppStateProvider>
      <HashRouter>
        <Shell />
      </HashRouter>
    </AppStateProvider>
  );
}
