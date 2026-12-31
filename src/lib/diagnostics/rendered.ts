import type { DeckOutline } from '../deck';
import { contrastFindings } from '../contrast';
import type { ContrastReport } from '../contrast';
import { classifyLayout } from '../layout-check';
import type { SlideLayoutMeasurement } from '../layout-check';
import {
  DIAGNOSTIC_IGNORE_SEMANTICS,
  DIAGNOSTICS_RULESET_VERSION,
  DIAGNOSTICS_SCHEMA_VERSION,
  RENDERED_DIAGNOSTICS_TOOL_NAME,
  RENDERED_DIAGNOSTIC_UNAVAILABLE,
} from './contract';
import type {
  RenderedDiagnosticFinding,
  RenderedDiagnosticReport,
  UnavailableDiagnosticCheck,
} from './contract';
import { RENDERED_DIAGNOSTIC_RULES } from './rules';
import { lineStartOffsets, sourceLineSpan } from './spans';

export interface RenderedDiagnosticInput {
  markdown: string;
  deck: DeckOutline;
  /** Browser-measured slide boxes from the presentation diagnostic adapter. */
  layoutMeasurements?: SlideLayoutMeasurement[];
  /** Browser-measured contrast reports from the presentation diagnostic adapter. */
  contrastReport?: ContrastReport;
}

function unavailableReason(rule: 'contrast' | 'layout-geometry'): string {
  return rule === 'contrast'
    ? 'No rendered contrast report was supplied; provide the browser-measured report to evaluate this check.'
    : 'No rendered layout measurements were supplied; provide the browser-measured boxes to evaluate this check.';
}

/**
 * Convert browser-measured layout and contrast payloads into the portable
 * diagnostic shape. The adapter itself is pure; only the supplied data is
 * trusted as rendered evidence. Missing measurements remain unavailable.
 */
export function buildRenderedDiagnosticReport({
  markdown,
  deck,
  layoutMeasurements,
  contrastReport,
}: RenderedDiagnosticInput): RenderedDiagnosticReport {
  const lineStarts = lineStartOffsets(markdown);
  const findings: RenderedDiagnosticFinding[] = [];

  if (contrastReport) {
    const definition = RENDERED_DIAGNOSTIC_RULES.contrast;
    for (const finding of contrastFindings(contrastReport, deck)) {
      findings.push({
        id: finding.id,
        rule: 'contrast',
        ruleVersion: definition.version,
        severity: finding.severity,
        basis: finding.basis,
        slideIndex: finding.slideIndex,
        source: sourceLineSpan(finding.line, markdown, lineStarts),
        title: finding.title,
        rationale: finding.why,
        suggestion: finding.suggestion,
        evidence: { kind: definition.evidenceKind, summary: definition.evidenceSummary },
        uncertainty: definition.uncertainty,
        criteria: definition.criteria.map(criterion => ({ ...criterion })),
      });
    }
  }

  if (layoutMeasurements) {
    const definition = RENDERED_DIAGNOSTIC_RULES['layout-geometry'];
    for (const warning of classifyLayout(layoutMeasurements)) {
      const slide = deck.slides[warning.slideIndex];
      findings.push({
        id: `layout-geometry-${warning.slideIndex}-${warning.kind}`,
        rule: 'layout-geometry',
        ruleVersion: definition.version,
        severity: 'warning',
        basis: 'heuristic',
        slideIndex: warning.slideIndex,
        source: sourceLineSpan(slide?.contentLine ?? slide?.startLine ?? 0, markdown, lineStarts),
        title: warning.kind === 'overflow'
          ? 'Slide content overflows the rendered canvas'
          : 'Slide content is close to the rendered edge',
        rationale: warning.detail,
        suggestion: 'Review the slide geometry and adjust content or layout. This is a measurement-based heuristic, not an automatic fix.',
        evidence: { kind: definition.evidenceKind, summary: definition.evidenceSummary },
        uncertainty: definition.uncertainty,
        criteria: definition.criteria.map(criterion => ({ ...criterion })),
      });
    }
  }

  findings.sort((a, b) => (a.slideIndex ?? -1) - (b.slideIndex ?? -1)
    || a.rule.localeCompare(b.rule)
    || a.id.localeCompare(b.id));

  const errors = findings.filter(finding => finding.severity === 'error').length;
  const detected = findings.filter(finding => finding.basis === 'detected').length;
  const unavailableChecks: UnavailableDiagnosticCheck[] = RENDERED_DIAGNOSTIC_UNAVAILABLE
    .filter(check => (check.rule === 'contrast' ? !contrastReport : !layoutMeasurements))
    .map(check => ({ rule: check.rule, reason: unavailableReason(check.rule) }));

  return {
    schemaVersion: DIAGNOSTICS_SCHEMA_VERSION,
    rulesetVersion: DIAGNOSTICS_RULESET_VERSION,
    tool: RENDERED_DIAGNOSTICS_TOOL_NAME,
    deck: {
      title: deck.title,
      language: deck.metadata.lang ?? null,
      slideCount: deck.slides.length,
    },
    summary: {
      total: findings.length,
      errors,
      warnings: findings.length - errors,
      detected,
      heuristics: findings.length - detected,
    },
    findings,
    unavailableChecks,
    ignore: { ...DIAGNOSTIC_IGNORE_SEMANTICS },
  };
}
