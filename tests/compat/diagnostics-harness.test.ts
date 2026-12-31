import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderDeck } from '../../src/lib/marp';
import { reviewRenderedDeck } from '../../src/lib/review-service';
import { diagnoseMarkdown } from '../../src/lib/diagnostics/headless';
import { buildSourceDiagnosticReport } from '../../src/lib/diagnostics/source';
import type { SourceDiagnosticReport } from '../../src/lib/diagnostics/contract';

const root = process.cwd();
const compatibilityRoot = path.join(root, 'tests/fixtures/compatibility');
const goldenPath = path.join(root, 'tests/fixtures/diagnostics-golden.md');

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

describe('portable diagnostics Node harness', () => {
  it('matches browser review across the shared compatibility fixtures and keeps their notes private', async () => {
    const manifest = JSON.parse(readFileSync(path.join(compatibilityRoot, 'manifest.json'), 'utf8')) as {
      fixtures: { id: string; path: string; expect?: { notesInclude?: string[] } }[];
    };
    for (const fixture of manifest.fixtures) {
      const source = readFileSync(path.join(compatibilityRoot, fixture.path), 'utf8');
      const rendered = await renderDeck(source);
      const browser = reviewRenderedDeck({
        markdown: source,
        deck: rendered.deck,
        slideTokens: rendered.slideTokens,
      }).review;
      const headless = await diagnoseMarkdown(source);
      expect(browser, fixture.id).not.toBeNull();
      expect(comparableFindings(headless), fixture.id).toEqual(browser!.findings.map(finding => ({
        rule: finding.rule,
        severity: finding.severity,
        basis: finding.basis,
        slideIndex: finding.slideIndex,
        line: finding.line,
        title: finding.title,
        rationale: finding.why,
        suggestion: finding.suggestion,
      })));
      for (const sentinel of fixture.expect?.notesInclude ?? []) {
        expect(JSON.stringify(headless), fixture.id).not.toContain(sentinel);
      }
    }
  });

  it('emits the same JSON through the Node CLI harness and sync source builder', async () => {
    const markdown = readFileSync(goldenPath, 'utf8');
    const result = spawnSync(process.execPath, ['scripts/diagnostics.mjs', goldenPath], {
      cwd: root,
      encoding: 'utf8',
      timeout: 60000,
    });
    expect(result.status, result.stderr).toBe(0);
    const cliReport = JSON.parse(result.stdout) as SourceDiagnosticReport;
    expect(cliReport).toEqual(await diagnoseMarkdown(markdown));
    const rendered = await renderDeck(markdown);
    expect(cliReport).toEqual(buildSourceDiagnosticReport({
      markdown,
      slideTokens: rendered.slideTokens,
      deck: rendered.deck,
    }));
  });
});
