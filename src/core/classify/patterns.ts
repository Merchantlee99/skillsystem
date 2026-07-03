/**
 * Aggregate individual failure signals into FailurePatterns: same signature
 * across traces = one pattern with N occurrences. Patterns are the unit the
 * candidate generator reasons about ("this failure repeats — propose a fix").
 */
import type { FailurePattern, FailureSignal } from '../schemas';
import { DETECTOR_META } from './detectors';

export function aggregatePatterns(signals: FailureSignal[]): FailurePattern[] {
  const groups = new Map<string, FailureSignal[]>();
  for (const s of signals) {
    const key = `${s.category}:${s.signature}`;
    const list = groups.get(key) ?? [];
    list.push(s);
    groups.set(key, list);
  }
  const patterns: FailurePattern[] = [];
  for (const [, group] of groups) {
    const first = group[0];
    const meta = DETECTOR_META[first.signature] ?? { title: first.signature, description: '' };
    patterns.push({
      id: `pat-${first.signature.replace(/_/g, '-')}`,
      category: first.category,
      signature: first.signature,
      title: meta.title,
      description: meta.description,
      severity: Math.max(...group.map((s) => s.severity)) as 1 | 2 | 3,
      occurrences: group.length,
      traceIds: [...new Set(group.map((s) => s.traceId))],
      evidence: group.map((s) => ({ traceId: s.traceId, runId: s.runId, stepId: s.stepId, note: s.note })),
      detectorId: first.detectorId,
    });
  }
  // stable order: severity desc, occurrences desc, id asc
  return patterns.sort(
    (a, b) => b.severity - a.severity || b.occurrences - a.occurrences || a.id.localeCompare(b.id),
  );
}
