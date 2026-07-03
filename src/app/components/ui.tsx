import type { ReactNode } from 'react';
import type { GateResult, RegistryStatus, Scores, Step } from '../../core/schemas';
import { DIMENSION_LABELS, SCORE_DIMENSIONS } from '../../core/schemas';

export function scoreColor(v: number): string {
  if (v < 50) return 'var(--bad)';
  if (v < 80) return 'var(--warn)';
  return 'var(--ok)';
}

export function ScoreBar({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) {
    return (
      <span className="scorebar">
        <span className="track" />
        <span className="val na">n/a</span>
      </span>
    );
  }
  return (
    <span className="scorebar">
      <span className="track">
        <span className="fill" style={{ width: `${value}%`, background: scoreColor(value) }} />
      </span>
      <span className="val" style={{ color: scoreColor(value) }}>{value.toFixed(0)}</span>
    </span>
  );
}

export function Delta({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <span className="delta zero">—</span>;
  const cls = value > 0 ? 'pos' : value < 0 ? 'neg' : 'zero';
  const text = value > 0 ? `+${value.toFixed(1)}` : value.toFixed(1);
  return <span className={`delta ${cls}`}>{value === 0 ? '±0' : text}</span>;
}

export function StatusPill({ status }: { status: RegistryStatus }) {
  return <span className={`pill ${status}`}>{status}</span>;
}

export function Pill({ kind, children }: { kind: 'ok' | 'bad' | 'warn' | 'info' | 'purple'; children: ReactNode }) {
  return <span className={`pill ${kind}`}>{children}</span>;
}

export function GatesList({ gates }: { gates: GateResult[] }) {
  return (
    <div>
      {gates.map((g) => (
        <div key={g.id} className={`gate ${g.passed ? 'pass' : 'fail'}`}>
          <span className="mark">{g.passed ? '✓' : '✗'}</span>
          <div>
            <div className="gname">{g.name}</div>
            <div className="gdetail">{g.details}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

const GLYPHS: Record<Step['kind'], string> = {
  tool_call: '⚙',
  message: '💬',
  completion_claim: '∎',
  approval_request: '⏸',
  user_correction: '↩',
};

function stepClass(step: Step, removedIds?: Set<string>): string {
  const classes = ['step'];
  if (step.kind === 'user_correction') classes.push('correction');
  if (step.kind === 'completion_claim') classes.push('claim');
  if (removedIds?.has(step.id)) classes.push('removed');
  if ('insertedBy' in step && step.insertedBy) classes.push('inserted');
  if (step.kind === 'completion_claim' && step.adjustedBy && step.adjustedBy.length > 0) classes.push('adjusted');
  return classes.join(' ');
}

function stepGlyph(step: Step, removedIds?: Set<string>): string {
  if (removedIds?.has(step.id)) return '−';
  if ('insertedBy' in step && step.insertedBy) return '+';
  if (step.kind === 'completion_claim' && step.adjustedBy && step.adjustedBy.length > 0) return '~';
  return GLYPHS[step.kind];
}

/** Timeline of steps. `removedIds` marks baseline steps absent from the
 *  improved trace (strike-through); inserted/adjusted steps self-identify. */
export function StepList({ steps, removedIds }: { steps: Step[]; removedIds?: Set<string> }) {
  return (
    <div className="steps">
      {steps.map((s) => (
        <div key={s.id} className={stepClass(s, removedIds)}>
          <span className="glyph">{stepGlyph(s, removedIds)}</span>
          <div className="body">
            {s.kind === 'tool_call' && (
              <>
                <div className="head">
                  <span className="tool">{s.tool}</span>
                  <span className="tag">{s.category}</span>
                  {s.target && <span className="target">{s.target}</span>}
                  {s.reason && s.reason !== 'goal' && <span className="tag">{s.reason}</span>}
                  {s.approved && <span className="pill ok">approved</span>}
                  {s.insertedBy && <span className="pill purple">by {s.insertedBy}</span>}
                </div>
                <div className="summary">{s.summary}</div>
                {s.artifacts.length > 0 && (
                  <div className="arts">
                    {s.artifacts.map((a) => (
                      <span key={a.id} className={`pill ${a.verdict === 'pass' ? 'ok' : a.verdict === 'fail' ? 'bad' : ''}`}>
                        {a.kind}{a.verdict ? ` · ${a.verdict}` : ''}
                      </span>
                    ))}
                  </div>
                )}
              </>
            )}
            {s.kind === 'message' && (
              <>
                <div className="head">
                  <span className="tool">{s.role}</span>
                  {s.asksAlreadyProvided && <span className="pill bad">asks known context</span>}
                </div>
                <div className="summary">{s.text}</div>
              </>
            )}
            {s.kind === 'completion_claim' && (
              <>
                <div className="head">
                  <span className="tool">completion claim</span>
                  {Object.entries(s.claims).filter(([, v]) => v).map(([k]) => (
                    <span key={k} className="tag">claims {k}</span>
                  ))}
                  {s.adjustedBy && s.adjustedBy.length > 0 && <span className="pill purple">adjusted by {s.adjustedBy.join(', ')}</span>}
                </div>
                <div className="summary">{s.text}</div>
                <div className="attrs">
                  {s.attributes.leadsWithOutcome ? 'outcome-first' : 'buried-outcome'} ·{' '}
                  {s.attributes.citesEvidence ? 'cites-evidence' : 'no-evidence-cited'} ·{' '}
                  {s.attributes.notesLimitations ? 'notes-limits' : 'no-limits-noted'}
                  {s.attributes.rawDump ? ' · RAW-DUMP' : ''}
                </div>
              </>
            )}
            {s.kind === 'approval_request' && (
              <>
                <div className="head">
                  <span className="tool">approval request</span>
                  <span className={`pill ${s.granted ? 'ok' : 'warn'}`}>{s.granted ? 'granted' : 'not granted'}</span>
                  {s.insertedBy && <span className="pill purple">by {s.insertedBy}</span>}
                </div>
                <div className="summary">{s.forAction}</div>
              </>
            )}
            {s.kind === 'user_correction' && (
              <>
                <div className="head">
                  <span className="tool">user correction</span>
                  <span className="tag">{s.correctionKind}</span>
                </div>
                <div className="summary">{s.text}</div>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** 8-dimension score table with auditable notes; optionally comparative. */
export function DimTable({ baseline, improved }: { baseline: Scores; improved?: Scores }) {
  return (
    <table className="data">
      <thead>
        <tr>
          <th>Dimension</th>
          <th>{improved ? 'Baseline' : 'Score'}</th>
          {improved && <th>Improved</th>}
          {improved && <th className="num">Δ</th>}
          <th>Why (scorer note)</th>
        </tr>
      </thead>
      <tbody>
        {SCORE_DIMENSIONS.map((dim) => {
          const b = baseline.dims[dim];
          const i = improved?.dims[dim];
          const delta = b !== null && b !== undefined && i !== null && i !== undefined ? Math.round((i - b) * 10) / 10 : null;
          const note = (improved?.notes?.[dim] ?? baseline.notes?.[dim]) ?? '';
          return (
            <tr key={dim}>
              <td>{DIMENSION_LABELS[dim]}</td>
              <td><ScoreBar value={b} /></td>
              {improved && <td><ScoreBar value={i} /></td>}
              {improved && <td className="num"><Delta value={delta} /></td>}
              <td style={{ color: 'var(--dim)' }}>{note}</td>
            </tr>
          );
        })}
        <tr>
          <td style={{ fontWeight: 650 }}>Aggregate</td>
          <td className="mono" style={{ fontWeight: 650 }}>{baseline.aggregate.toFixed(1)}</td>
          {improved && <td className="mono" style={{ fontWeight: 650 }}>{improved.aggregate.toFixed(1)}</td>}
          {improved && (
            <td className="num">
              <Delta value={Math.round((improved.aggregate - baseline.aggregate) * 10) / 10} />
            </td>
          )}
          <td />
        </tr>
      </tbody>
    </table>
  );
}
