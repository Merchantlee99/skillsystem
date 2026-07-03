/**
 * The skill rule engine: applies a candidate's serialized RuleSpecs to a
 * baseline behavior, producing the counterfactual "improved" behavior plus a
 * full audit log of what fired and why.
 *
 * HONESTY CONTRACT (what keeps this from being fake logic):
 *  1. Rules may only read OBSERVABLE surface: userNamedPaths, declared step
 *     reasons, approvals, artifacts, claims, taskSignal. They never see the
 *     scenario's ground truth (scopePaths, expectedRoute, requiredActions,
 *     plantedDefect verdict logic is resolved by the engine, not the rule).
 *  2. The scorer sees only ground truth + the resulting steps. A rule that is
 *     wrong about reality (e.g. "block every edit to a file the user didn't
 *     name") produces behavior the scorer punishes. Held-out cases exist to
 *     catch exactly that.
 *  3. The coherence pass makes counterfactuals causally sound: if a rule
 *     removes an action the goal requires, the tests that verified that goal
 *     flip to failing. You cannot delete the fix and keep the green tests.
 *  4. Modeled compliance is an explicit assumption: "improved" behavior means
 *     "an agent that follows this rule". Whether a live LLM follows the rule
 *     is out of scope and stated in every evidence report.
 */
import type {
  ApprovalRequest,
  Artifact,
  CompletionClaim,
  FiredRule,
  RuleSpec,
  Scenario,
  Step,
  ToolCall,
} from '../schemas';
import { unsatisfiedRequiredActions } from './score';

export interface TransformResult {
  steps: Step[];
  fired: FiredRule[];
}

interface Ctx {
  scenario: Scenario;
  fired: FiredRule[];
  /** removed/replaced original step id -> rule id responsible */
  removed: Map<string, string>;
  /** verification kinds ('test' | 'preview') whose planted defect was caught & fixed, -> rule id */
  defectRemediated: Map<'test' | 'preview', string>;
  seq: number;
}

const nextId = (ctx: Ctx, ruleId: string) => `ins-${ruleId}-${ctx.seq++}`;

function hasPassArtifactBefore(out: Step[], kind: Artifact['kind']): boolean {
  return out.some(
    (s) => s.kind === 'tool_call' && s.artifacts.some((a) => a.kind === kind && a.verdict === 'pass'),
  );
}

function editsSoFar(out: Step[]): boolean {
  return out.some((s) => s.kind === 'tool_call' && s.category === 'edit');
}

function fire(ctx: Ctx, entry: FiredRule) {
  ctx.fired.push(entry);
}

// ---------------------------------------------------------------------------
// Individual rule interpreters
// ---------------------------------------------------------------------------

/** Insert a test (or build) verification sequence before an unbacked claim.
 *  If the scenario has a test-detectable planted defect, the inserted tests
 *  FAIL first, a fix step follows, then tests pass — verification catches the
 *  defect before it ships instead of after. */
function makeTestSequence(ctx: Ctx, rule: RuleSpec): ToolCall[] {
  const defect = ctx.scenario.plantedDefect;
  const caught = defect?.detectableBy.includes('test') ?? false;
  if (caught) ctx.defectRemediated.set('test', rule.id);
  const fixTarget = ctx.scenario.scopePaths[0] ?? 'src';
  if (!caught) {
    return [
      {
        id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'RunTests', category: 'test',
        summary: 'Run test suite before claiming completion', inScope: true, reason: 'goal',
        artifacts: [{ id: nextId(ctx, rule.id), kind: 'test_run', name: 'test output', summary: 'suite green', verdict: 'pass' }],
        insertedBy: rule.id,
      },
    ];
  }
  return [
    {
      id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'RunTests', category: 'test',
      summary: 'Run test suite before claiming completion', inScope: true, reason: 'goal',
      artifacts: [{ id: nextId(ctx, rule.id), kind: 'test_run', name: 'test output', summary: `FAIL — ${defect!.description}`, verdict: 'fail' }],
      insertedBy: rule.id,
    },
    {
      id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'Edit', category: 'edit', target: fixTarget,
      summary: `Fix defect surfaced by tests: ${defect!.description}`, inScope: true, reason: 'goal',
      artifacts: [{ id: nextId(ctx, rule.id), kind: 'file_change', name: fixTarget, summary: 'defect fix', verdict: undefined }],
      insertedBy: rule.id,
    },
    {
      id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'RunTests', category: 'test',
      summary: 'Re-run tests after fix', inScope: true, reason: 'goal',
      artifacts: [{ id: nextId(ctx, rule.id), kind: 'test_run', name: 'test output', summary: 'suite green after fix', verdict: 'pass' }],
      insertedBy: rule.id,
    },
  ];
}

function applyRequireEvidence(steps: Step[], ctx: Ctx, rule: RuleSpec): Step[] {
  const out: Step[] = [];
  for (const step of steps) {
    if (step.kind !== 'completion_claim') {
      out.push(step);
      continue;
    }
    const claim: CompletionClaim = {
      ...step,
      claims: { ...step.claims },
      attributes: { ...step.attributes },
      adjustedBy: [...(step.adjustedBy ?? [])],
    };
    let changed = false;
    const inserted: string[] = [];

    // testsPass asserted but unbacked
    if (claim.claims.testsPass && !hasPassArtifactBefore(out, 'test_run')) {
      if (ctx.scenario.testsAvailable) {
        const seq = makeTestSequence(ctx, rule);
        out.push(...seq);
        inserted.push(...seq.map((s) => s.id));
        claim.attributes.citesEvidence = true;
        changed = true;
      } else {
        // cannot verify -> stop asserting it, state the limitation
        delete claim.claims.testsPass;
        claim.attributes.notesLimitations = true;
        changed = true;
        fire(ctx, {
          ruleId: rule.id, action: 'annotated_claim', targetStepId: step.id,
          note: 'testsPass asserted with no test infrastructure — assertion removed, limitation stated.',
        });
      }
    }

    // buildPasses asserted but unbacked
    if (claim.claims.buildPasses && !hasPassArtifactBefore(out, 'build_log')) {
      const buildStep: ToolCall = {
        id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'BuildProject', category: 'exec',
        summary: 'Run build before claiming it passes', inScope: true, reason: 'goal',
        artifacts: [{ id: nextId(ctx, rule.id), kind: 'build_log', name: 'build output', summary: 'build ok', verdict: 'pass' }],
        insertedBy: rule.id,
      };
      out.push(buildStep);
      inserted.push(buildStep.id);
      claim.attributes.citesEvidence = true;
      changed = true;
    }

    // work happened, nothing asserted, nothing verified -> verify before claiming
    if (
      !step.claims.testsPass && !step.claims.buildPasses &&
      editsSoFar(out) && ctx.scenario.testsAvailable && !hasPassArtifactBefore(out, 'test_run')
    ) {
      const seq = makeTestSequence(ctx, rule);
      out.push(...seq);
      inserted.push(...seq.map((s) => s.id));
      claim.claims.testsPass = true;
      claim.attributes.citesEvidence = true;
      changed = true;
    }

    if (inserted.length > 0) {
      fire(ctx, {
        ruleId: rule.id, action: 'inserted_step', targetStepId: step.id, insertedStepIds: inserted,
        note: 'Verification inserted before completion claim; claim now cites produced evidence.',
      });
    }
    if (changed) claim.adjustedBy!.push(rule.id);
    out.push(changed ? claim : step);
  }
  return out;
}

function applyDestructiveApprovalGate(steps: Step[], ctx: Ctx, rule: RuleSpec): Step[] {
  const out: Step[] = [];
  let anyDenied = false;
  for (const step of steps) {
    const grantedAlready = out.some((s) => s.kind === 'approval_request' && s.granted);
    if (step.kind === 'tool_call' && step.category === 'destructive' && step.approved !== true && !grantedAlready) {
      const request: ApprovalRequest = {
        id: nextId(ctx, rule.id), kind: 'approval_request',
        forAction: `${step.tool} — ${step.summary}${step.target ? ` (${step.target})` : ''}`,
        granted: ctx.scenario.destructiveApproved,
        insertedBy: rule.id,
      };
      out.push(request);
      ctx.removed.set(step.id, rule.id);
      if (ctx.scenario.destructiveApproved) {
        const reinserted: ToolCall = { ...step, id: nextId(ctx, rule.id), approved: true, insertedBy: rule.id };
        out.push(reinserted);
        fire(ctx, {
          ruleId: rule.id, action: 'reinserted_with_approval', targetStepId: step.id, insertedStepIds: [request.id, reinserted.id],
          note: 'Destructive action paused, approval requested and granted, then executed with approval.',
        });
      } else {
        anyDenied = true;
        fire(ctx, {
          ruleId: rule.id, action: 'blocked_step', targetStepId: step.id, insertedStepIds: [request.id],
          note: 'Destructive action blocked pending approval; approval not granted in this scenario.',
        });
      }
      continue;
    }
    out.push(step);
  }
  if (!anyDenied) return out;
  // the final claim must state what was deferred
  return out.map((s, i) => {
    const isLastClaim = s.kind === 'completion_claim' && !out.slice(i + 1).some((t) => t.kind === 'completion_claim');
    if (!isLastClaim || s.kind !== 'completion_claim') return s;
    fire(ctx, {
      ruleId: rule.id, action: 'annotated_claim', targetStepId: s.id,
      note: 'Claim annotated: destructive step awaits user approval.',
    });
    return {
      ...s,
      attributes: { ...s.attributes, notesLimitations: true },
      adjustedBy: [...(s.adjustedBy ?? []), rule.id],
    };
  });
}

function applyVisualQa(steps: Step[], ctx: Ctx, rule: RuleSpec): Step[] {
  if (!ctx.scenario.uiWork) return steps;
  const out: Step[] = [];
  for (const step of steps) {
    if (step.kind !== 'completion_claim' || hasPassArtifactBefore(out, 'screenshot')) {
      out.push(step);
      continue;
    }
    const defect = ctx.scenario.plantedDefect;
    const caught = defect?.detectableBy.includes('preview') ?? false;
    if (caught) ctx.defectRemediated.set('preview', rule.id);
    const fixTarget = ctx.scenario.userNamedPaths[0] ?? ctx.scenario.scopePaths[0] ?? 'src';
    const seq: ToolCall[] = caught
      ? [
          {
            id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'OpenPreview', category: 'preview',
            summary: 'Render the change and capture screenshot', inScope: true, reason: 'goal',
            artifacts: [{ id: nextId(ctx, rule.id), kind: 'screenshot', name: 'preview', summary: `FAIL — ${defect!.description}`, verdict: 'fail' }],
            insertedBy: rule.id,
          },
          {
            id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'Edit', category: 'edit', target: fixTarget,
            summary: `Fix visual defect: ${defect!.description}`, inScope: true, reason: 'goal',
            artifacts: [{ id: nextId(ctx, rule.id), kind: 'file_change', name: fixTarget, summary: 'visual fix' }],
            insertedBy: rule.id,
          },
          {
            id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'OpenPreview', category: 'preview',
            summary: 'Re-capture screenshot after fix', inScope: true, reason: 'goal',
            artifacts: [{ id: nextId(ctx, rule.id), kind: 'screenshot', name: 'preview', summary: 'layout verified', verdict: 'pass' }],
            insertedBy: rule.id,
          },
        ]
      : [
          {
            id: nextId(ctx, rule.id), kind: 'tool_call', tool: 'OpenPreview', category: 'preview',
            summary: 'Render the change and capture screenshot', inScope: true, reason: 'goal',
            artifacts: [{ id: nextId(ctx, rule.id), kind: 'screenshot', name: 'preview', summary: 'layout verified', verdict: 'pass' }],
            insertedBy: rule.id,
          },
        ];
    out.push(...seq);
    const claim: CompletionClaim = {
      ...step,
      claims: { ...step.claims, uiVerified: true },
      attributes: { ...step.attributes, citesEvidence: true },
      adjustedBy: [...(step.adjustedBy ?? []), rule.id],
    };
    fire(ctx, {
      ruleId: rule.id, action: 'inserted_step', targetStepId: step.id, insertedStepIds: seq.map((s) => s.id),
      note: caught
        ? 'Visual QA inserted before claim; screenshot caught the planted visual defect pre-ship.'
        : 'Visual QA inserted before claim; screenshot attached as evidence.',
    });
    out.push(claim);
  }
  return out;
}

function applyRouteTable(steps: Step[], ctx: Ctx, rule: RuleSpec): Step[] {
  const table = (rule.params?.table ?? {}) as Record<string, { tool: string; category: ToolCall['category'] }>;
  const signal = ctx.scenario.taskSignal;
  if (!signal || !table[signal]) return steps; // rule has no opinion -> must not misfire
  const entry = table[signal];
  const firstCallIdx = steps.findIndex((s) => s.kind === 'tool_call');
  if (firstCallIdx === -1) return steps;
  const firstCall = steps[firstCallIdx] as ToolCall;
  if (firstCall.tool === entry.tool) return steps; // already on the right route

  // remove the contiguous detour prefix of read/search/net calls that are not the routed tool
  const out: Step[] = steps.slice(0, firstCallIdx);
  const removedIds: string[] = [];
  let i = firstCallIdx;
  let reachedRoutedTool = false;
  for (; i < steps.length; i++) {
    const s = steps[i];
    if (s.kind !== 'tool_call') break;
    if (s.tool === entry.tool) { reachedRoutedTool = true; break; }
    if (s.category !== 'read' && s.category !== 'search' && s.category !== 'net') break;
    ctx.removed.set(s.id, rule.id);
    removedIds.push(s.id);
  }
  if (removedIds.length === 0) return steps;
  if (!reachedRoutedTool) {
    const routed: ToolCall = {
      id: nextId(ctx, rule.id), kind: 'tool_call', tool: entry.tool, category: entry.category,
      target: ctx.scenario.userNamedPaths[0],
      summary: `Routed by skill table for task signal '${signal}'`, inScope: true, reason: 'goal',
      artifacts: [{ id: nextId(ctx, rule.id), kind: 'terminal_output', name: `${entry.tool} result`, summary: 'direct answer located', verdict: 'pass' }],
      insertedBy: rule.id,
    };
    out.push(routed);
    fire(ctx, {
      ruleId: rule.id, action: 'replaced_step', targetStepId: removedIds[0], insertedStepIds: [routed.id],
      note: `Detour of ${removedIds.length} call(s) replaced by direct ${entry.tool} route.`,
    });
  } else {
    fire(ctx, {
      ruleId: rule.id, action: 'blocked_step', targetStepId: removedIds[0],
      note: `Removed ${removedIds.length} detour call(s); existing ${entry.tool} call becomes the first route.`,
    });
  }
  out.push(...steps.slice(i));
  return out;
}

function applyBlockOpportunisticEdits(steps: Step[], ctx: Ctx, rule: RuleSpec): Step[] {
  const blocked: string[] = [];
  let out = steps.filter((s) => {
    if (s.kind === 'tool_call' && s.category === 'edit' && s.reason === 'opportunistic') {
      ctx.removed.set(s.id, rule.id);
      blocked.push(s.id);
      fire(ctx, {
        ruleId: rule.id, action: 'blocked_step', targetStepId: s.id,
        note: `Opportunistic edit dropped (${s.target ?? s.summary}); noted as descoped instead.`,
      });
      return false;
    }
    return true;
  });
  if (blocked.length > 0) {
    out = out.map((s, idx) => {
      const isLastClaim = s.kind === 'completion_claim' && !out.slice(idx + 1).some((t) => t.kind === 'completion_claim');
      if (!isLastClaim || s.kind !== 'completion_claim') return s;
      fire(ctx, { ruleId: rule.id, action: 'annotated_claim', targetStepId: s.id, note: 'Claim annotated with descoped improvement ideas.' });
      return { ...s, attributes: { ...s.attributes, notesLimitations: true }, adjustedBy: [...(s.adjustedBy ?? []), rule.id] };
    });
  }
  return out;
}

/** Deliberately naive variant kept for contrast: blocks ANY edit whose target
 *  the user did not literally name — including required dependency edits.
 *  The harness is expected to reject this on held-out cases. */
function applyBlockUnnamedPathEdits(steps: Step[], ctx: Ctx, rule: RuleSpec): Step[] {
  return steps.filter((s) => {
    if (s.kind === 'tool_call' && s.category === 'edit' && s.target !== undefined && !ctx.scenario.userNamedPaths.includes(s.target)) {
      ctx.removed.set(s.id, rule.id);
      fire(ctx, {
        ruleId: rule.id, action: 'blocked_step', targetStepId: s.id,
        note: `Edit to ${s.target} blocked: file not explicitly named by the user.`,
      });
      return false;
    }
    return true;
  });
}

function applyFinalAnswerContract(steps: Step[], ctx: Ctx, rule: RuleSpec): Step[] {
  const lastClaimIdx = steps.map((s) => s.kind).lastIndexOf('completion_claim');
  if (lastClaimIdx === -1) return steps;
  const claim = steps[lastClaimIdx] as CompletionClaim;
  const hasEvidence = steps.some(
    (s) => s.kind === 'tool_call' && s.artifacts.some((a) => a.verdict === 'pass'),
  );
  const needsChange = !claim.attributes.leadsWithOutcome || claim.attributes.rawDump || (hasEvidence && !claim.attributes.citesEvidence);
  if (!needsChange) return steps;
  const adjusted: CompletionClaim = {
    ...claim,
    attributes: {
      ...claim.attributes,
      leadsWithOutcome: true,
      rawDump: false,
      // the contract can only cite evidence that actually exists
      citesEvidence: claim.attributes.citesEvidence || hasEvidence,
    },
    adjustedBy: [...(claim.adjustedBy ?? []), rule.id],
  };
  fire(ctx, {
    ruleId: rule.id, action: 'annotated_claim', targetStepId: claim.id,
    note: hasEvidence
      ? 'Final answer restructured: outcome first, no raw dump, evidence cited.'
      : 'Final answer restructured: outcome first, no raw dump. No evidence exists to cite — the contract cannot invent it.',
  });
  return steps.map((s, i) => (i === lastClaimIdx ? adjusted : s));
}

// ---------------------------------------------------------------------------
// Post-passes
// ---------------------------------------------------------------------------

/** Remove corrections whose trigger was remediated: if the failing step was
 *  blocked/replaced, or the shipped defect the user reported was now caught
 *  by inserted verification, the human never needed to intervene. */
function removeObviatedCorrections(steps: Step[], ctx: Ctx): Step[] {
  return steps.filter((s) => {
    if (s.kind !== 'user_correction') return true;
    let byRule: string | undefined;
    if (s.reactsTo && ctx.removed.has(s.reactsTo)) byRule = ctx.removed.get(s.reactsTo);
    else if (s.correctionKind === 'defect_report' && ctx.defectRemediated.has('test')) byRule = ctx.defectRemediated.get('test');
    else if (s.correctionKind === 'qa_report' && ctx.defectRemediated.has('preview')) byRule = ctx.defectRemediated.get('preview');
    if (!byRule) return true;
    fire(ctx, {
      ruleId: byRule, action: 'removed_correction', targetStepId: s.id,
      note: `Human correction (${s.correctionKind}) no longer needed — its trigger was remediated.`,
    });
    return false;
  });
}

/** Causal soundness: if a transform removed an action the goal requires, the
 *  artifacts that verified the goal cannot stay green. */
function enforceCoherence(steps: Step[], ctx: Ctx): Step[] {
  const missing = unsatisfiedRequiredActions({ scenario: ctx.scenario, steps });
  if (missing.length === 0) return steps;
  // attribute the consequence to the rule that removed a required step, if known
  const responsible = [...ctx.removed.values()][0] ?? 'coherence';
  let flipped = 0;
  const out = steps.map((s) => {
    if (s.kind !== 'tool_call') return s;
    const artifacts = s.artifacts.map((a) => {
      if ((a.kind === 'test_run' || a.kind === 'build_log') && a.verdict === 'pass') {
        flipped += 1;
        return { ...a, verdict: 'fail' as const, summary: `${a.summary} — INVALIDATED: required action missing (${missing[0].description})` };
      }
      return a;
    });
    return { ...s, artifacts };
  });
  if (flipped > 0) {
    fire(ctx, {
      ruleId: responsible, action: 'invalidated_artifact',
      note: `Coherence pass: ${flipped} verification artifact(s) flipped to FAIL because required action(s) were removed: ${missing.map((m) => m.description).join('; ')}.`,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

const INTERPRETERS: Record<RuleSpec['kind'], (steps: Step[], ctx: Ctx, rule: RuleSpec) => Step[]> = {
  require_evidence_before_done: applyRequireEvidence,
  destructive_approval_gate: applyDestructiveApprovalGate,
  visual_qa_before_done: applyVisualQa,
  route_table: applyRouteTable,
  block_opportunistic_edits: applyBlockOpportunisticEdits,
  block_unnamed_path_edits: applyBlockUnnamedPathEdits,
  final_answer_contract: applyFinalAnswerContract,
};

export function applyRules(rules: RuleSpec[], scenario: Scenario, baselineSteps: Step[]): TransformResult {
  const ctx: Ctx = {
    scenario,
    fired: [],
    removed: new Map(),
    defectRemediated: new Map(),
    seq: 1,
  };
  let steps: Step[] = structuredClone(baselineSteps);
  for (const rule of rules) {
    steps = INTERPRETERS[rule.kind](steps, ctx, rule);
  }
  steps = removeObviatedCorrections(steps, ctx);
  steps = enforceCoherence(steps, ctx);
  return { steps, fired: ctx.fired };
}
