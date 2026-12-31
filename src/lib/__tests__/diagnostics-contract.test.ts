import { describe, expect, it } from 'vitest';
import { renderDeck } from '../marp';
import { reviewRenderedDeck } from '../review-service';
import { diagnoseMarkdown } from '../diagnostics/headless';
import { buildRenderedDiagnosticReport } from '../diagnostics/rendered';
import { SOURCE_DIAGNOSTIC_RULES } from '../diagnostics/rules';
import {
  DIAGNOSTIC_IGNORE_SEMANTICS,
  DIAGNOSTICS_RULESET_VERSION,
  DIAGNOSTICS_SCHEMA_VERSION,
  DIAGNOSTICS_TOOL_NAME,
  RENDERED_DIAGNOSTICS_TOOL_NAME,
  RENDERED_DIAGNOSTIC_UNAVAILABLE,
} from '../diagnostics/contract';
import type { SourceDiagnosticReport } from '../diagnostics/contract';
import type { ContrastReport } from '../contrast';
import type { SlideLayoutMeasurement } from '../layout-check';
import contractSource from '../diagnostics/contract.ts?raw';
import headlessSource from '../diagnostics/headless.ts?raw';
import renderedSource from '../diagnostics/rendered.ts?raw';
import rulesSource from '../diagnostics/rules.ts?raw';
import sourceSource from '../diagnostics/source.ts?raw';
import spansSource from '../diagnostics/spans.ts?raw';
import golden from '../../../tests/fixtures/diagnostics-golden.md?raw';

const PRIVATE_SENTINEL = 'PRIVATE_DIAGNOSTIC_NOTE';

function comparableFindings(report: SourceDiagnosticReport) {
  return report.findings.map(finding => ({
    rule: finding.rule,
    severity: finding.severity,
    basis: finding.basis,
    slideIndex: finding.slideIndex,
    line: finding.source.startLine,
    title: finding.title,
    rationale: finding.rationale,
    suggestion: finding.suggestion,
  }));
}

describe('portable source diagnostics contract', () => {
  it('matches browser review on the golden fixture and is deterministic', async () => {
    const rendered = await renderDeck(golden);
    const browser = reviewRenderedDeck({
      markdown: golden,
      deck: rendered.deck,
      slideTokens: rendered.slideTokens,
    }).review;
    const first = await diagnoseMarkdown(golden);
    const second = await diagnoseMarkdown(golden);
    expect(second).toEqual(first);
    expect(browser).not.toBeNull();
    expect(comparableFindings(first)).toEqual(browser!.findings.map(finding => ({
      rule: finding.rule,
      severity: finding.severity,
      basis: finding.basis,
      slideIndex: finding.slideIndex,
      line: finding.line,
      title: finding.title,
      rationale: finding.why,
      suggestion: finding.suggestion,
    })));
    expect(first.findings.map(finding => finding.rule)).toEqual(expect.arrayContaining([
      'heading-level',
      'image-alt',
      'link-text',
      'plain-language',
      'diagram-description',
    ]));
  });

  it('produces versioned rule metadata, source spans and proposal-only repairs', async () => {
    const report = await diagnoseMarkdown(golden);
    expect(report.schemaVersion).toBe(DIAGNOSTICS_SCHEMA_VERSION);
    expect(report.rulesetVersion).toBe(DIAGNOSTICS_RULESET_VERSION);
    expect(report.tool).toBe(DIAGNOSTICS_TOOL_NAME);
    expect(report.ignore).toEqual(DIAGNOSTIC_IGNORE_SEMANTICS);
    expect(report.unavailableChecks).toEqual(RENDERED_DIAGNOSTIC_UNAVAILABLE);

    for (const finding of report.findings) {
      const definition = SOURCE_DIAGNOSTIC_RULES[finding.rule];
      expect(finding.ruleVersion).toBe(definition.version);
      expect(finding.uncertainty).toBe(definition.uncertainty);
      expect(finding.evidence).toEqual({
        kind: definition.evidenceKind,
        summary: definition.evidenceSummary,
      });
      expect(finding.criteria).toEqual(definition.criteria);
      expect(finding.source.startLine).toBeLessThanOrEqual(finding.source.endLine);
      expect(golden.slice(finding.source.startOffset, finding.source.endOffset).length).toBeGreaterThan(0);
      if (finding.repair) {
        expect(finding.repair.requiresConfirmation).toBe(true);
        expect(finding.repair.span.startOffset).toBeLessThanOrEqual(finding.repair.span.endOffset);
      }
    }
    expect(report.findings.some(finding => finding.rule === 'image-alt' && finding.repair?.requiresInput)).toBe(true);
    expect(report.findings.some(finding => finding.rule === 'link-text' && finding.repair?.requiresInput)).toBe(true);
  });

  it('marks rendered checks unavailable and does not leak speaker notes into JSON', async () => {
    const report = await diagnoseMarkdown(golden);
    expect(JSON.stringify(report)).not.toContain(PRIVATE_SENTINEL);
    expect(report.unavailableChecks.map(check => check.rule)).toEqual(['contrast', 'layout-geometry']);
    for (const check of report.unavailableChecks) expect(check.reason).toMatch(/rendered/i);
    for (const rule of Object.values(SOURCE_DIAGNOSTIC_RULES)) {
      expect(rule.version).toBeGreaterThanOrEqual(1);
      expect(rule.evidenceSummary.length).toBeGreaterThan(0);
      expect(rule.uncertainty.length).toBeGreaterThan(0);
    }
  });

  it('emits rendered findings only from supplied measurements and keeps missing ones unavailable', async () => {
    const rendered = await renderDeck(golden);
    const layout: SlideLayoutMeasurement = {
      slideIndex: 0,
      scrollWidth: 1400,
      scrollHeight: 800,
      clientWidth: 1280,
      clientHeight: 720,
      contentBottomRatio: 1.2,
      contentRightRatio: 1.1,
      contentHeightRatio: 1.1,
    };
    const contrastReport: ContrastReport = {
      slides: [{
        slideIndex: 0,
        sampled: 2,
        lowCount: 1,
        uncertainCount: 1,
        low: [{ text: 'In order to check the golden fixture.', ratio: 2.1, threshold: 4.5, largeText: false }],
        uncertain: [{ text: 'In order to check the golden fixture.', reason: 'a gradient or background image' }],
      }],
    };

    const missing = buildRenderedDiagnosticReport({ markdown: golden, deck: rendered.deck });
    expect(missing.tool).toBe(RENDERED_DIAGNOSTICS_TOOL_NAME);
    expect(missing.findings).toEqual([]);
    expect(missing.unavailableChecks.map(check => check.rule)).toEqual(['contrast', 'layout-geometry']);
    for (const check of missing.unavailableChecks) expect(check.reason).toContain('No rendered');

    const contrastOnly = buildRenderedDiagnosticReport({
      markdown: golden,
      deck: rendered.deck,
      contrastReport,
    });
    expect(contrastOnly.unavailableChecks.map(check => check.rule)).toEqual(['layout-geometry']);
    expect(contrastOnly.findings.filter(finding => finding.rule === 'contrast')).toHaveLength(2);
    expect(contrastOnly.findings.some(finding => finding.title.includes('cannot be verified'))).toBe(true);

    const complete = buildRenderedDiagnosticReport({
      markdown: golden,
      deck: rendered.deck,
      layoutMeasurements: [layout],
      contrastReport,
    });
    expect(complete.unavailableChecks).toEqual([]);
    expect(complete.findings.map(finding => finding.rule)).toEqual(['contrast', 'contrast', 'layout-geometry']);
    const low = complete.findings.find(finding => finding.rule === 'contrast' && finding.id.includes('contrast-low'));
    expect(low?.criteria[0]?.id).toBe('WCAG 2.2 SC 1.4.3');
    expect(low?.evidence.kind).toBe('rendered-dom');
    const geometry = complete.findings.find(finding => finding.rule === 'layout-geometry');
    expect(geometry?.title).toContain('overflows');
    expect(geometry?.basis).toBe('heuristic');
    expect(geometry?.criteria[0]?.id).toBe('WCAG 2.2 SC 1.4.10');
    expect(golden.slice(geometry?.source.startOffset, geometry?.source.endOffset).length).toBeGreaterThan(0);
  });

  it('keeps the portable core free of browser, Svelte and editor-service dependencies', () => {
    for (const source of [contractSource, headlessSource, renderedSource, rulesSource, sourceSource, spansSource]) {
      expect(source).not.toMatch(/svelte|DOMParser|document\.|window\.|localStorage/);
    }
    expect(headlessSource).not.toContain("from '../marp'");
    expect(headlessSource).not.toContain("from '../presentation-html'");
    expect(headlessSource).not.toContain("from '../review-service'");
    expect(headlessSource).toContain("from '../marp-native'");
    expect(renderedSource).toContain('contrastFindings');
    expect(renderedSource).toContain('classifyLayout');
    expect(renderedSource).not.toContain('getComputedStyle');
    expect(renderedSource).not.toContain('getBoundingClientRect');
    expect(renderedSource).not.toContain("from '../presentation-diagnostics'");
  });
});
