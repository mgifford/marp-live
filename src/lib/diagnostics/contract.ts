import type { ReviewRuleId } from '../review';

export const DIAGNOSTICS_SCHEMA_VERSION = 1 as const;
export const DIAGNOSTICS_RULESET_VERSION = 1 as const;
export const DIAGNOSTICS_TOOL_NAME = 'marp-live-source-diagnostics' as const;

export type SourceDiagnosticRuleId = Exclude<ReviewRuleId, 'contrast'>;
export type RenderedDiagnosticRuleId = 'contrast' | 'layout-geometry';
export type DiagnosticRuleId = SourceDiagnosticRuleId | RenderedDiagnosticRuleId;
export type DiagnosticSeverity = 'error' | 'warning';
export type DiagnosticBasis = 'detected' | 'heuristic' | 'manual';
export type DiagnosticEvidenceKind = 'front-matter' | 'marp-token' | 'source-text';

export interface DiagnosticCriterionReference {
  /** Stable criterion identifier, for example "WCAG 2.2 SC 1.1.1". */
  id: string;
  title: string;
  note?: string;
}

/** Zero-based line numbers and character offsets; endOffset is exclusive. */
export interface DiagnosticSourceSpan {
  startLine: number;
  endLine: number;
  startOffset: number;
  endOffset: number;
}

export interface DiagnosticEvidence {
  kind: DiagnosticEvidenceKind;
  summary: string;
}

/** A source edit proposal. Consumers must preview/confirm it; the core never writes source. */
export interface DiagnosticRepairProposal {
  description: string;
  span: DiagnosticSourceSpan;
  replacement: string;
  requiresInput: boolean;
  requiresConfirmation: true;
}

export interface DiagnosticFinding {
  /** Stable content-addressed key; consumers own ignore lists keyed by this id. */
  id: string;
  rule: SourceDiagnosticRuleId;
  ruleVersion: number;
  severity: DiagnosticSeverity;
  basis: DiagnosticBasis;
  slideIndex: number | null;
  source: DiagnosticSourceSpan;
  title: string;
  rationale: string;
  suggestion: string;
  evidence: DiagnosticEvidence;
  uncertainty: string;
  criteria: DiagnosticCriterionReference[];
  repair?: DiagnosticRepairProposal;
}

export interface DiagnosticDeckSummary {
  title: string;
  language: string | null;
  slideCount: number;
}

export interface DiagnosticSummary {
  total: number;
  errors: number;
  warnings: number;
  detected: number;
  heuristics: number;
}

export interface UnavailableDiagnosticCheck {
  rule: RenderedDiagnosticRuleId;
  reason: string;
}

export interface DiagnosticIgnoreSemantics {
  key: 'id';
  appliedByCore: false;
  storage: 'consumer-owned';
}

export const DIAGNOSTIC_IGNORE_SEMANTICS: DiagnosticIgnoreSemantics = {
  key: 'id',
  appliedByCore: false,
  storage: 'consumer-owned',
};

export const RENDERED_DIAGNOSTIC_UNAVAILABLE: readonly UnavailableDiagnosticCheck[] = [
  {
    rule: 'contrast',
    reason: 'Requires rendered slide DOM and computed styles; use the optional rendered diagnostic adapter.',
  },
  {
    rule: 'layout-geometry',
    reason: 'Requires rendered slide layout and geometry; use the optional rendered diagnostic adapter.',
  },
];

export interface SourceDiagnosticReport {
  schemaVersion: typeof DIAGNOSTICS_SCHEMA_VERSION;
  rulesetVersion: typeof DIAGNOSTICS_RULESET_VERSION;
  tool: typeof DIAGNOSTICS_TOOL_NAME;
  deck: DiagnosticDeckSummary;
  summary: DiagnosticSummary;
  findings: DiagnosticFinding[];
  unavailableChecks: UnavailableDiagnosticCheck[];
  ignore: DiagnosticIgnoreSemantics;
}
