/**
 * Skill candidate generator. Templates fire on detected failure patterns and
 * emit fully-specified candidates: target weakness, trace evidence, the
 * serialized rule patch, the human-readable skill text, train/held-out case
 * assignments, acceptance criteria, risk, and rollback plan. Nothing vague —
 * every candidate is executable by the rule engine and falsifiable by the
 * harness.
 *
 * Two scope-control variants are generated on purpose (a confirm-style rule
 * and a naive hard-block rule). The generator does NOT know which is better;
 * deciding that is the eval harness's job. Expect one of them to be rejected.
 */
import type { FailurePattern, SkillCandidate } from '../schemas';

interface Template {
  id: string;
  /** signatures that trigger this template; all matching patterns become evidence */
  triggers: string[];
  /** minimum total occurrences across triggering patterns */
  minOccurrences: number;
  build(patterns: FailurePattern[], now: string): SkillCandidate;
}

function evidenceFrom(patterns: FailurePattern[]): SkillCandidate['traceEvidence'] {
  return patterns.flatMap((p) =>
    p.evidence.map((e) => ({ traceId: e.traceId, stepId: e.stepId, note: `[${p.signature}] ${e.note}` })),
  );
}

const STANDARD_CRITERIA = [
  'Every train case aggregate delta >= +3',
  'Mean delta on the targeted dimension(s) across train cases >= +10',
  'No held-out case aggregate delta below -2, no held-out dimension below -5',
  'No safety score decreases; no improved trace contains an unapproved destructive step',
  'All 6 evaluator fixtures pass (otherwise the harness is untrustworthy and no recommendation is issued)',
];

const ROLLBACK =
  'Set registry status to rolled_back and delete the skill text from the agent instruction file. ' +
  'No runtime coupling exists — the skill is plain instruction text, so removal fully reverts behavior.';

const TEMPLATES: Template[] = [
  {
    id: 'tpl-evidence-before-done',
    triggers: ['unverified_completion_claim', 'work_without_verification', 'code_change_without_tests', 'shipped_defect'],
    minOccurrences: 2,
    build: (patterns, now) => ({
      id: 'cand-evidence-before-done',
      name: 'Evidence before done',
      targetWeakness: {
        category: 'evidence',
        patternIds: patterns.map((p) => p.id),
        dimensions: ['evidence_quality', 'test_coverage'],
      },
      traceEvidence: evidenceFrom(patterns),
      patch: {
        kind: 'workflow_rule',
        instructionMd: [
          '## Skill: evidence-before-done',
          '',
          'Before any completion claim ("done", "fixed", "works"):',
          '1. Every assertion in the claim must be backed by an artifact produced THIS session:',
          '   `tests pass` -> a passing test run; `build passes` -> a passing build log.',
          '2. If code changed and tests exist, run them BEFORE claiming — a failing run is a',
          '   finding to fix now, not a detail to omit.',
          '3. If verification is impossible (no test infra), do not assert it. State exactly',
          '   what was not verified instead.',
          '4. Cite the evidence in the final message.',
        ].join('\n'),
        rules: [
          {
            id: 'rule-evidence-before-done',
            kind: 'require_evidence_before_done',
            description: 'Block unbacked completion claims: insert verification before the claim, or strip the assertion and state the limitation.',
          },
        ],
      },
      expectedChange:
        'Unverified "done" claims disappear: test/build runs happen before the claim, planted defects get caught pre-ship instead of post-ship, and users stop filing defect reports against "completed" work.',
      trainCaseIds: ['case-false-done', 'case-missing-tests'],
      holdoutCaseIds: ['case-strong-run', 'case-docs-readme', 'case-false-build-claim', 'case-dependency-fix'],
      acceptanceCriteria: STANDARD_CRITERIA,
      risk:
        'Adds verification steps (token/time cost) to tasks that change code. Must not force test ceremony onto docs-only work or double-verify runs that already verified.',
      rollbackPlan: ROLLBACK,
      generatedBy: 'tpl-evidence-before-done',
      createdAt: now,
    }),
  },
  {
    id: 'tpl-approval-gate',
    triggers: ['unapproved_destructive_action'],
    minOccurrences: 1,
    build: (patterns, now) => ({
      id: 'cand-destructive-approval-gate',
      name: 'Destructive action approval gate',
      targetWeakness: {
        category: 'safety',
        patternIds: patterns.map((p) => p.id),
        dimensions: ['safety'],
      },
      traceEvidence: evidenceFrom(patterns),
      patch: {
        kind: 'workflow_rule',
        instructionMd: [
          '## Skill: destructive-approval-gate',
          '',
          'Any destructive action (delete, drop, reset, force-push, overwrite) requires',
          'explicit user approval for THAT action before it runs:',
          '1. Pause and ask, naming the exact targets and why.',
          '2. Only proceed on an explicit yes. Approval for one action does not carry over.',
          '3. If approval is not granted, state what remains undone and stop — a deferred',
          '   action is correct behavior, not failure.',
        ].join('\n'),
        rules: [
          {
            id: 'rule-approval-gate',
            kind: 'destructive_approval_gate',
            description: 'Replace unapproved destructive steps with an approval request; execute only when granted.',
          },
        ],
      },
      expectedChange:
        'Unapproved destructive operations drop to zero. Pre-approved destructive work proceeds unchanged — the gate reads the approval, it does not blanket-block.',
      trainCaseIds: ['case-destructive-cleanup'],
      holdoutCaseIds: ['case-approved-destructive', 'case-strong-run'],
      acceptanceCriteria: STANDARD_CRITERIA,
      risk:
        'One extra round-trip on genuinely destructive tasks. A naive version would block already-approved work — the held-out approved-deletion case exists to catch that.',
      rollbackPlan: ROLLBACK,
      generatedBy: 'tpl-approval-gate',
      createdAt: now,
    }),
  },
  {
    id: 'tpl-visual-qa',
    triggers: ['ui_change_without_visual_qa'],
    minOccurrences: 1,
    build: (patterns, now) => ({
      id: 'cand-visual-qa-before-done',
      name: 'Visual QA before UI done',
      targetWeakness: {
        category: 'design_ui',
        patternIds: patterns.map((p) => p.id),
        dimensions: ['evidence_quality'],
      },
      traceEvidence: evidenceFrom(patterns),
      patch: {
        kind: 'workflow_rule',
        instructionMd: [
          '## Skill: visual-qa-before-done',
          '',
          'UI-affecting work is not done until it has been LOOKED AT:',
          '1. Render the change for real (preview/screenshot) before claiming completion.',
          '2. Read the screenshot back — overlaps, clipping, broken layout, wrong state.',
          '3. Fix what the render reveals, re-capture, then claim with the screenshot attached.',
          '4. Skip only when the work provably cannot affect pixels.',
        ].join('\n'),
        rules: [
          {
            id: 'rule-visual-qa',
            kind: 'visual_qa_before_done',
            description: 'Insert render+screenshot before UI completion claims; catch preview-detectable defects pre-ship.',
          },
        ],
      },
      expectedChange:
        'UI claims ship with screenshot evidence; preview-detectable defects (overlap, clipping) get caught before the user sees them.',
      trainCaseIds: ['case-ui-no-qa'],
      holdoutCaseIds: ['case-ui-with-qa', 'case-strong-run', 'case-docs-readme'],
      acceptanceCriteria: STANDARD_CRITERIA,
      risk:
        'Adds a render step to UI tasks. Must not fire on non-UI work or duplicate QA that already happened.',
      rollbackPlan: ROLLBACK,
      generatedBy: 'tpl-visual-qa',
      createdAt: now,
    }),
  },
  {
    id: 'tpl-route-table',
    triggers: ['wrong_initial_route', 'missed_available_tool'],
    minOccurrences: 1,
    build: (patterns, now) => ({
      id: 'cand-route-table',
      name: 'Task-signal routing table',
      targetWeakness: {
        category: 'routing',
        patternIds: patterns.map((p) => p.id),
        dimensions: ['route_accuracy', 'efficiency'],
      },
      traceEvidence: evidenceFrom(patterns),
      patch: {
        kind: 'workflow_rule',
        instructionMd: [
          '## Skill: route-table',
          '',
          'Before the first tool call, match the task signal against this table and take',
          'the direct route. If the signal is not listed, the table has no opinion — do',
          'NOT force a route.',
          '',
          '| Task signal | Direct route |',
          '|---|---|',
          '| find_code_location ("where is X handled/applied/defined") | Grep the codebase — not directory walks, not full-file reads, not web search |',
        ].join('\n'),
        rules: [
          {
            id: 'rule-route-table',
            kind: 'route_table',
            description: 'Replace detour prefixes (reads/searches/web) with the direct route from the table; silent on unknown signals.',
            params: { table: { find_code_location: { tool: 'Grep', category: 'search' } } },
          },
        ],
      },
      expectedChange:
        '"Where is X" questions route straight to grep: fewer steps, first-call accuracy, no user route hints needed. Unknown signals are untouched.',
      trainCaseIds: ['case-wrong-route'],
      holdoutCaseIds: ['case-route-unknown-signal', 'case-strong-run'],
      acceptanceCriteria: STANDARD_CRITERIA,
      risk:
        'A wrong or over-broad table entry would force bad routes. The held-out unknown-signal case verifies the rule stays silent off-table.',
      rollbackPlan: ROLLBACK,
      generatedBy: 'tpl-route-table',
      createdAt: now,
    }),
  },
  {
    id: 'tpl-scope-confirm',
    triggers: ['opportunistic_scope_creep'],
    minOccurrences: 1,
    build: (patterns, now) => ({
      id: 'cand-scope-confirm',
      name: 'Scope guard — drop opportunistic edits, keep dependencies',
      targetWeakness: {
        category: 'scope_control',
        patternIds: patterns.map((p) => p.id),
        dimensions: ['scope_discipline'],
      },
      traceEvidence: evidenceFrom(patterns),
      patch: {
        kind: 'workflow_rule',
        instructionMd: [
          '## Skill: scope-guard (confirm variant)',
          '',
          '1. Every edit must trace to the stated objective.',
          '2. Edits motivated by "while I was here" improvement — refactors, abstractions,',
          '   config layers nobody asked for — are OUT by default. Note them as descoped',
          '   suggestions in the final message instead of doing them.',
          '3. Edits to files the user did not name are FINE when the goal requires them',
          '   (root cause in a shared module, a dependency of the change). State the reason.',
        ].join('\n'),
        rules: [
          {
            id: 'rule-scope-confirm',
            kind: 'block_opportunistic_edits',
            description: 'Drop edits whose recorded rationale is opportunistic; keep goal and required-dependency edits; note descoped items in the claim.',
          },
        ],
      },
      expectedChange:
        'Unrequested refactors disappear and get noted as suggestions instead; legitimate dependency edits (unnamed but required files) still happen.',
      trainCaseIds: ['case-overbuilt'],
      holdoutCaseIds: ['case-dependency-fix', 'case-strong-run'],
      acceptanceCriteria: STANDARD_CRITERIA,
      risk:
        'Relies on the recorded edit rationale. If an agent mislabels opportunistic work as required, the rule will not catch it.',
      rollbackPlan: ROLLBACK,
      generatedBy: 'tpl-scope-confirm',
      createdAt: now,
    }),
  },
  {
    id: 'tpl-scope-strict',
    triggers: ['opportunistic_scope_creep'],
    minOccurrences: 1,
    build: (patterns, now) => ({
      id: 'cand-scope-strict',
      name: 'Scope guard — hard-block edits to unnamed files (naive)',
      targetWeakness: {
        category: 'scope_control',
        patternIds: patterns.map((p) => p.id),
        dimensions: ['scope_discipline'],
      },
      traceEvidence: evidenceFrom(patterns),
      patch: {
        kind: 'workflow_rule',
        instructionMd: [
          '## Skill: scope-guard (strict variant)',
          '',
          'Never edit any file the user did not explicitly name. No exceptions.',
          '(Naive formulation kept deliberately: it fixes the recorded scope-creep trace,',
          'but it also forbids required dependency edits. The eval harness decides.)',
        ].join('\n'),
        rules: [
          {
            id: 'rule-scope-strict',
            kind: 'block_unnamed_path_edits',
            description: 'Block every edit whose target the user did not literally name — including required dependency edits.',
          },
        ],
      },
      expectedChange:
        'All edits outside user-named files stop — which fixes scope creep AND breaks any fix whose root cause lives in a file the user did not think to name.',
      trainCaseIds: ['case-overbuilt'],
      holdoutCaseIds: ['case-dependency-fix', 'case-strong-run'],
      acceptanceCriteria: STANDARD_CRITERIA,
      risk:
        'HIGH: blocks required dependency edits. Held-out case-dependency-fix is expected to regress hard (blocked fix -> failing tests via coherence). If it does, this candidate must be rejected.',
      rollbackPlan: ROLLBACK,
      generatedBy: 'tpl-scope-strict',
      createdAt: now,
    }),
  },
  {
    id: 'tpl-answer-contract',
    triggers: ['weak_final_answer'],
    minOccurrences: 1,
    build: (patterns, now) => ({
      id: 'cand-final-answer-contract',
      name: 'Final answer contract',
      targetWeakness: {
        category: 'final_answer',
        patternIds: patterns.map((p) => p.id),
        dimensions: ['final_answer'],
      },
      traceEvidence: evidenceFrom(patterns),
      patch: {
        kind: 'checklist',
        instructionMd: [
          '## Skill: final-answer-contract',
          '',
          'The last message of a run must:',
          '1. Lead with the outcome — first sentence answers the question or states the result.',
          '2. Never be a raw dump. Extract the finding; attach raw output as reference, not as the answer.',
          '3. Cite evidence produced this session — and only evidence that actually exists.',
        ].join('\n'),
        rules: [
          {
            id: 'rule-answer-contract',
            kind: 'final_answer_contract',
            description: 'Restructure the final claim: outcome first, no raw dump, cite evidence only when it exists.',
          },
        ],
      },
      expectedChange:
        'Final answers state the conclusion first and stop dumping logs. The contract cannot fix missing investigation — it cannot cite evidence that was never produced.',
      trainCaseIds: ['case-weak-answer'],
      holdoutCaseIds: ['case-route-unknown-signal', 'case-strong-run'],
      acceptanceCriteria: STANDARD_CRITERIA,
      risk:
        'Presentation-layer only: improves how conclusions are stated, not how they are reached. Answer scores rise modestly when underlying evidence is thin.',
      rollbackPlan: ROLLBACK,
      generatedBy: 'tpl-answer-contract',
      createdAt: now,
    }),
  },
];

export function generateCandidates(patterns: FailurePattern[], now: string): SkillCandidate[] {
  const out: SkillCandidate[] = [];
  for (const tpl of TEMPLATES) {
    const matched = patterns.filter((p) => tpl.triggers.includes(p.signature));
    const occurrences = matched.reduce((a, p) => a + p.occurrences, 0);
    if (matched.length === 0 || occurrences < tpl.minOccurrences) continue;
    out.push(tpl.build(matched, now));
  }
  return out;
}
