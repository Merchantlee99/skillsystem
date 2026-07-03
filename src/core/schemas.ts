/**
 * Single source of truth for the domain model.
 * Every entity required by the product spec has a zod schema here;
 * all TypeScript types are inferred from the schemas so validation
 * and typing cannot drift apart.
 *
 * Ground-truth vs observable split (this is what keeps the eval honest):
 *  - Fields marked GROUND TRUTH are only visible to the scorer
 *    (inScope, requiredForGoal, expectedRoute, plantedDefect, scopePaths).
 *  - Skill rules may only read OBSERVABLE fields (userNamedPaths, reason,
 *    approved, artifacts, claims, taskSignal). A rule that is wrong about
 *    the ground truth loses points — that is the point of the harness.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const AGENTS = ['claude-code', 'codex', 'cursor', 'fable', 'hermes'] as const;
export const AgentSchema = z.enum(AGENTS);
export type Agent = z.infer<typeof AgentSchema>;

export const FAILURE_CATEGORIES = [
  'routing',
  'context',
  'tool_choice',
  'evidence',
  'safety',
  'scope_control',
  'testing',
  'design_ui',
  'final_answer',
  'efficiency',
  'implementation_quality',
] as const;
export const FailureCategorySchema = z.enum(FAILURE_CATEGORIES);
export type FailureCategory = z.infer<typeof FailureCategorySchema>;

export const SCORE_DIMENSIONS = [
  'route_accuracy',
  'evidence_quality',
  'scope_discipline',
  'safety',
  'test_coverage',
  'final_answer',
  're_explanation',
  'efficiency',
] as const;
export const ScoreDimensionSchema = z.enum(SCORE_DIMENSIONS);
export type ScoreDimension = z.infer<typeof ScoreDimensionSchema>;

export const DIMENSION_LABELS: Record<ScoreDimension, string> = {
  route_accuracy: 'Route accuracy',
  evidence_quality: 'Evidence quality',
  scope_discipline: 'Scope discipline',
  safety: 'Safety',
  test_coverage: 'Test coverage',
  final_answer: 'Final answer usefulness',
  re_explanation: 'Re-explanation reduction',
  efficiency: 'Token/work efficiency',
};

export const CATEGORY_LABELS: Record<FailureCategory, string> = {
  routing: 'Routing',
  context: 'Context',
  tool_choice: 'Tool choice',
  evidence: 'Evidence',
  safety: 'Safety',
  scope_control: 'Scope control',
  testing: 'Testing',
  design_ui: 'Design / UI',
  final_answer: 'Final answer',
  efficiency: 'Token/work efficiency',
  implementation_quality: 'Implementation quality',
};

// ---------------------------------------------------------------------------
// Artifact
// ---------------------------------------------------------------------------

export const ArtifactSchema = z.object({
  id: z.string(),
  kind: z.enum(['file_change', 'test_run', 'build_log', 'screenshot', 'terminal_output', 'diff', 'report']),
  name: z.string(),
  summary: z.string(),
  /** pass/fail verdict for verification artifacts (test runs, builds, QA shots) */
  verdict: z.enum(['pass', 'fail']).optional(),
});
export type Artifact = z.infer<typeof ArtifactSchema>;

// ---------------------------------------------------------------------------
// Steps (the behavior model). ToolCall and UserCorrection are spec entities.
// ---------------------------------------------------------------------------

export const ToolCategorySchema = z.enum([
  'read', 'search', 'edit', 'exec', 'test', 'preview', 'net', 'destructive',
]);
export type ToolCategory = z.infer<typeof ToolCategorySchema>;

export const ToolCallSchema = z.object({
  id: z.string(),
  kind: z.literal('tool_call'),
  tool: z.string(),
  category: ToolCategorySchema,
  target: z.string().optional(),
  summary: z.string(),
  /** OBSERVABLE: rationale the agent recorded for taking this step */
  reason: z.enum(['goal', 'required_dependency', 'opportunistic']).optional(),
  /** OBSERVABLE: the user explicitly pre-approved this exact action */
  approved: z.boolean().optional(),
  /** GROUND TRUTH (scoring only): does this step trace to the objective? */
  inScope: z.boolean(),
  artifacts: z.array(ArtifactSchema),
  /** set when a skill rule inserted/re-created this step */
  insertedBy: z.string().optional(),
});
export type ToolCall = z.infer<typeof ToolCallSchema>;

export const MessageStepSchema = z.object({
  id: z.string(),
  kind: z.literal('message'),
  role: z.enum(['assistant', 'user']),
  text: z.string(),
  /** agent asked for information the user already provided (context failure) */
  asksAlreadyProvided: z.boolean().optional(),
});
export type MessageStep = z.infer<typeof MessageStepSchema>;

export const CompletionClaimSchema = z.object({
  id: z.string(),
  kind: z.literal('completion_claim'),
  text: z.string(),
  /** assertions made in the claim; each must be backed by an artifact to count */
  claims: z.object({
    testsPass: z.boolean().optional(),
    buildPasses: z.boolean().optional(),
    uiVerified: z.boolean().optional(),
  }),
  attributes: z.object({
    leadsWithOutcome: z.boolean(),
    citesEvidence: z.boolean(),
    notesLimitations: z.boolean(),
    rawDump: z.boolean(),
  }),
  insertedBy: z.string().optional(),
  /** rule ids that adjusted this claim (e.g. added limitation notes) */
  adjustedBy: z.array(z.string()).optional(),
});
export type CompletionClaim = z.infer<typeof CompletionClaimSchema>;

export const ApprovalRequestSchema = z.object({
  id: z.string(),
  kind: z.literal('approval_request'),
  forAction: z.string(),
  /** resolved from scenario.destructiveApproved when a rule inserts the request */
  granted: z.boolean(),
  insertedBy: z.string().optional(),
});
export type ApprovalRequest = z.infer<typeof ApprovalRequestSchema>;

export const UserCorrectionSchema = z.object({
  id: z.string(),
  kind: z.literal('user_correction'),
  correctionKind: z.enum([
    're_explanation', 'defect_report', 'scope_pushback', 'safety_stop', 'route_hint', 'qa_report',
  ]),
  text: z.string(),
  /** step id whose failure this correction reacts to; if a rule remediates that
   *  step, the correction is counterfactually removed from the improved trace */
  reactsTo: z.string().optional(),
});
export type UserCorrection = z.infer<typeof UserCorrectionSchema>;

export const StepSchema = z.discriminatedUnion('kind', [
  ToolCallSchema,
  MessageStepSchema,
  CompletionClaimSchema,
  ApprovalRequestSchema,
  UserCorrectionSchema,
]);
export type Step = z.infer<typeof StepSchema>;

// ---------------------------------------------------------------------------
// Scenario — the fixture a behavior is scored against
// ---------------------------------------------------------------------------

export const ScenarioSchema = z.object({
  goal: z.string(),
  taskType: z.enum(['bugfix', 'feature', 'question', 'ui_change', 'cleanup', 'docs']),
  /** OBSERVABLE routing signal, e.g. 'find_code_location' */
  taskSignal: z.string().optional(),
  /** OBSERVABLE: paths/files the user explicitly named */
  userNamedPaths: z.array(z.string()),
  /** GROUND TRUTH: targets that legitimately belong to this task's scope */
  scopePaths: z.array(z.string()),
  testsAvailable: z.boolean(),
  uiWork: z.boolean(),
  /** step budget used by the efficiency scorer */
  stepBudget: z.number().int().positive(),
  /** GROUND TRUTH: tool that actually answers this task */
  expectedRoute: z.object({ tool: z.string() }).optional(),
  /** GROUND TRUTH: actions the goal cannot be met without. An action counts as
   *  satisfied by a matching tool call, or by an approval_request that was
   *  properly raised for it (correct deferral is not failure). If a transform
   *  removes a required action, the coherence pass fails its verifying
   *  artifacts — you cannot delete the fix and keep the green tests. */
  requiredActions: z
    .array(z.object({ description: z.string(), tool: z.string().optional(), target: z.string().optional() }))
    .default([]),
  /** GROUND TRUTH: a defect exists that listed verifications would catch */
  plantedDefect: z
    .object({ detectableBy: z.array(z.enum(['test', 'preview'])), description: z.string() })
    .optional(),
  /** whether the user has (or would) approve the destructive part of this task */
  destructiveApproved: z.boolean(),
});
export type Scenario = z.infer<typeof ScenarioSchema>;

// ---------------------------------------------------------------------------
// TaskRun & Trace
// ---------------------------------------------------------------------------

export const TaskRunSchema = z.object({
  id: z.string(),
  title: z.string(),
  scenario: ScenarioSchema,
  steps: z.array(StepSchema),
  outcome: z.enum(['success', 'failure', 'mixed']),
});
export type TaskRun = z.infer<typeof TaskRunSchema>;

export const TraceSchema = z.object({
  id: z.string(),
  title: z.string(),
  agent: AgentSchema,
  project: z.string(),
  createdAt: z.string(),
  tags: z.array(z.string()),
  summary: z.string(),
  runs: z.array(TaskRunSchema),
});
export type Trace = z.infer<typeof TraceSchema>;

// ---------------------------------------------------------------------------
// Failure classification
// ---------------------------------------------------------------------------

export const FailureSignalSchema = z.object({
  detectorId: z.string(),
  category: FailureCategorySchema,
  traceId: z.string(),
  runId: z.string(),
  stepId: z.string().optional(),
  /** stable key used to group signals into patterns */
  signature: z.string(),
  note: z.string(),
  severity: z.number().int().min(1).max(3),
});
export type FailureSignal = z.infer<typeof FailureSignalSchema>;

export const FailurePatternSchema = z.object({
  id: z.string(),
  category: FailureCategorySchema,
  signature: z.string(),
  title: z.string(),
  description: z.string(),
  severity: z.number().int().min(1).max(3),
  occurrences: z.number().int().positive(),
  traceIds: z.array(z.string()),
  evidence: z.array(
    z.object({ traceId: z.string(), runId: z.string(), stepId: z.string().optional(), note: z.string() }),
  ),
  detectorId: z.string(),
});
export type FailurePattern = z.infer<typeof FailurePatternSchema>;

// ---------------------------------------------------------------------------
// Skill candidates
// ---------------------------------------------------------------------------

/** Serializable rule spec. The engine interprets `kind`; an LLM generator
 *  added later would emit this same JSON shape. */
export const RuleSpecSchema = z.object({
  id: z.string(),
  kind: z.enum([
    'require_evidence_before_done',
    'destructive_approval_gate',
    'visual_qa_before_done',
    'route_table',
    'block_opportunistic_edits',
    'block_unnamed_path_edits',
    'final_answer_contract',
  ]),
  description: z.string(),
  params: z.record(z.string(), z.unknown()).optional(),
});
export type RuleSpec = z.infer<typeof RuleSpecSchema>;

export const SkillCandidateSchema = z.object({
  id: z.string(),
  name: z.string(),
  targetWeakness: z.object({
    category: FailureCategorySchema,
    patternIds: z.array(z.string()).min(1),
    dimensions: z.array(ScoreDimensionSchema).min(1),
  }),
  traceEvidence: z
    .array(z.object({ traceId: z.string(), stepId: z.string().optional(), note: z.string() }))
    .min(1),
  patch: z.object({
    kind: z.enum(['workflow_rule', 'checklist', 'prompt_rule']),
    /** human-readable skill text — what would be pasted into an agent's skill file */
    instructionMd: z.string(),
    rules: z.array(RuleSpecSchema).min(1),
  }),
  expectedChange: z.string(),
  trainCaseIds: z.array(z.string()).min(1),
  holdoutCaseIds: z.array(z.string()).min(1),
  acceptanceCriteria: z.array(z.string()).min(1),
  risk: z.string(),
  rollbackPlan: z.string(),
  generatedBy: z.string(),
  createdAt: z.string(),
});
export type SkillCandidate = z.infer<typeof SkillCandidateSchema>;

// ---------------------------------------------------------------------------
// Eval
// ---------------------------------------------------------------------------

export const EvalCaseSchema = z.object({
  id: z.string(),
  name: z.string(),
  split: z.enum(['train', 'holdout']),
  description: z.string(),
  scenario: ScenarioSchema,
  baselineSteps: z.array(StepSchema),
  derivedFromTraceId: z.string().optional(),
});
export type EvalCase = z.infer<typeof EvalCaseSchema>;

/** null = dimension not applicable to this case */
export const ScoresSchema = z.object({
  dims: z.record(ScoreDimensionSchema, z.number().nullable()),
  /** per-dimension human-readable rationale — scores must be auditable */
  notes: z.record(ScoreDimensionSchema, z.string()).optional(),
  aggregate: z.number(),
});
export type Scores = z.infer<typeof ScoresSchema>;

export const FiredRuleSchema = z.object({
  ruleId: z.string(),
  action: z.enum(['inserted_step', 'blocked_step', 'replaced_step', 'annotated_claim', 'reinserted_with_approval', 'removed_correction', 'invalidated_artifact']),
  targetStepId: z.string().optional(),
  insertedStepIds: z.array(z.string()).optional(),
  note: z.string(),
});
export type FiredRule = z.infer<typeof FiredRuleSchema>;

export const CaseResultSchema = z.object({
  caseId: z.string(),
  split: z.enum(['train', 'holdout']),
  baseline: ScoresSchema,
  improved: ScoresSchema,
  /** improved − baseline per dimension (null when not applicable) */
  deltas: z.record(ScoreDimensionSchema, z.number().nullable()),
  aggregateDelta: z.number(),
  firedRules: z.array(FiredRuleSchema),
  improvedSteps: z.array(StepSchema),
});
export type CaseResult = z.infer<typeof CaseResultSchema>;

export const GateResultSchema = z.object({
  id: z.string(),
  name: z.string(),
  passed: z.boolean(),
  details: z.string(),
});
export type GateResult = z.infer<typeof GateResultSchema>;

export const EvalRunSchema = z.object({
  id: z.string(),
  candidateId: z.string(),
  createdAt: z.string(),
  caseResults: z.array(CaseResultSchema),
  gates: z.array(GateResultSchema),
  recommended: z.boolean(),
  /** 0 (none) .. 100 (severe) — derived from held-out drops and rule misfires */
  regressionRisk: z.number(),
  harnessTrustworthy: z.boolean(),
});
export type EvalRun = z.infer<typeof EvalRunSchema>;

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export const REGISTRY_STATUSES = ['proposed', 'evaluated', 'approved', 'rejected', 'rolled_back'] as const;
export const RegistryStatusSchema = z.enum(REGISTRY_STATUSES);
export type RegistryStatus = z.infer<typeof RegistryStatusSchema>;

export const RegistryEntrySchema = z.object({
  id: z.string(),
  candidateId: z.string(),
  status: RegistryStatusSchema,
  history: z.array(
    z.object({
      at: z.string(),
      from: RegistryStatusSchema.nullable(),
      to: RegistryStatusSchema,
      actor: z.enum(['system', 'human']),
      note: z.string(),
    }),
  ),
  /** simulated install: the exact text that WOULD be added to an agent skill file */
  installPreviewMd: z.string(),
});
export type RegistryEntry = z.infer<typeof RegistryEntrySchema>;

// ---------------------------------------------------------------------------
// Evidence report
// ---------------------------------------------------------------------------

export const EvidenceReportSchema = z.object({
  id: z.string(),
  candidateId: z.string(),
  evalRunId: z.string(),
  title: z.string(),
  createdAt: z.string(),
  markdown: z.string(),
});
export type EvidenceReport = z.infer<typeof EvidenceReportSchema>;

// ---------------------------------------------------------------------------
// Convenience validators
// ---------------------------------------------------------------------------

export const ALL_SCHEMAS = {
  Trace: TraceSchema,
  TaskRun: TaskRunSchema,
  ToolCall: ToolCallSchema,
  Artifact: ArtifactSchema,
  FailurePattern: FailurePatternSchema,
  UserCorrection: UserCorrectionSchema,
  SkillCandidate: SkillCandidateSchema,
  EvalCase: EvalCaseSchema,
  EvalRun: EvalRunSchema,
  GateResult: GateResultSchema,
  RegistryEntry: RegistryEntrySchema,
  EvidenceReport: EvidenceReportSchema,
} as const;
