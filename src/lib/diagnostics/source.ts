import type { DeckOutline, DeckToken } from '../deck';
import { reviewDeck, reviewRepairReplacement } from '../review';
import type { ReviewRepair } from '../review';
import {
  DIAGNOSTIC_IGNORE_SEMANTICS,
  DIAGNOSTICS_RULESET_VERSION,
  DIAGNOSTICS_SCHEMA_VERSION,
  DIAGNOSTICS_TOOL_NAME,
  RENDERED_DIAGNOSTIC_UNAVAILABLE,
} from './contract';
import type {
  DiagnosticFinding,
  DiagnosticRepairProposal,
  DiagnosticSourceSpan,
  SourceDiagnosticReport,
} from './contract';
import { SOURCE_DIAGNOSTIC_RULES } from './rules';

export interface SourceDiagnosticInput {
  markdown: string;
  slideTokens: DeckToken[][];
  deck: DeckOutline;
}

function lineStartOffsets(markdown: string): number[] {
  const starts = [0];
  for (let index = 0; index < markdown.length; index += 1) {
    if (markdown[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

function lineAtOffset(offset: number, lineStarts: number[]): number {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if ((lineStarts[middle] ?? 0) <= offset) low = middle + 1;
    else high = middle - 1;
  }
  return Math.max(0, high);
}

function sourceLineSpan(line: number, markdown: string, lineStarts: number[]): DiagnosticSourceSpan {
  const clamped = Math.min(Math.max(0, line), Math.max(0, lineStarts.length - 1));
  const startOffset = lineStarts[clamped] ?? 0;
  let endOffset = lineStarts[clamped + 1] ?? markdown.length;
  if (endOffset > startOffset && markdown[endOffset - 1] === '\n') endOffset -= 1;
  if (endOffset > startOffset && markdown[endOffset - 1] === '\r') endOffset -= 1;
  return {
    startLine: clamped,
    endLine: clamped,
    startOffset,
    endOffset: Math.max(startOffset, endOffset),
  };
}

function repairProposal(
  repair: ReviewRepair,
  markdown: string,
  lineStarts: number[],
): DiagnosticRepairProposal {
  const startOffset = Math.max(0, Math.min(markdown.length, repair.start));
  const endOffset = Math.max(startOffset, Math.min(markdown.length, repair.end));
  const startLine = lineAtOffset(startOffset, lineStarts);
  const endLine = endOffset > startOffset ? lineAtOffset(endOffset - 1, lineStarts) : startLine;
  return {
    description: repair.description,
    span: { startLine, endLine, startOffset, endOffset },
    replacement: reviewRepairReplacement(repair, repair.editable ? repair.replacement : ''),
    requiresInput: repair.editable === true,
    requiresConfirmation: true,
  };
}

/**
 * Build the deterministic, browser-independent source diagnostic report.
 * Rendered contrast and geometry are explicitly listed as unavailable rather
 * than fabricated from source text.
 */
export function buildSourceDiagnosticReport({
  markdown,
  slideTokens,
  deck,
}: SourceDiagnosticInput): SourceDiagnosticReport {
  const lineStarts = lineStartOffsets(markdown);
  const review = reviewDeck(markdown, slideTokens, deck);
  const findings: DiagnosticFinding[] = [];

  for (const finding of review.findings) {
    if (finding.rule === 'contrast') continue;
    const definition = SOURCE_DIAGNOSTIC_RULES[finding.rule];
    const repair = finding.repair
      ? repairProposal(finding.repair, markdown, lineStarts)
      : undefined;
    findings.push({
      id: finding.id,
      rule: finding.rule,
      ruleVersion: definition.version,
      severity: finding.severity,
      basis: finding.basis,
      slideIndex: finding.slideIndex,
      source: sourceLineSpan(finding.line, markdown, lineStarts),
      title: finding.title,
      rationale: finding.why,
      suggestion: finding.suggestion,
      evidence: {
        kind: definition.evidenceKind,
        summary: definition.evidenceSummary,
      },
      uncertainty: definition.uncertainty,
      criteria: definition.criteria.map(criterion => ({ ...criterion })),
      ...(repair ? { repair } : {}),
    });
  }

  const errors = findings.filter(finding => finding.severity === 'error').length;
  const detected = findings.filter(finding => finding.basis === 'detected').length;
  return {
    schemaVersion: DIAGNOSTICS_SCHEMA_VERSION,
    rulesetVersion: DIAGNOSTICS_RULESET_VERSION,
    tool: DIAGNOSTICS_TOOL_NAME,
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
    unavailableChecks: RENDERED_DIAGNOSTIC_UNAVAILABLE.map(check => ({ ...check })),
    ignore: { ...DIAGNOSTIC_IGNORE_SEMANTICS },
  };
}
