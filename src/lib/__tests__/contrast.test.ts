import { describe, expect, it } from 'vitest';
import { contrastFindings, contrastRatio, isContrastReport, relativeLuminance, srgbChannel, summarizeContrast } from '../contrast';
import type { ContrastReport } from '../contrast';
import type { DeckOutline } from '../deck';

const deck: DeckOutline = {
  title: 'Contrast', metadata: {},
  slides: [{ index: 0, startLine: 4, endLine: 8, contentLine: 5, title: 'Low', headings: [{ level: 1, text: 'Low', line: 5 }], notes: [], resources: [], script: [] }],
};

describe('computed-style contrast heuristics', () => {
  it('computes the standard contrast ratio and extreme luminance values', () => {
    expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1, 5);
    expect(relativeLuminance([0, 0, 0])).toBe(0);
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.478, 2);
    expect(srgbChannel(255)).toBe(1);
  });

  it('turns a low-contrast slide sample into a heuristic warning at its slide content line', () => {
    const report: ContrastReport = { slides: [{
      slideIndex: 0, sampled: 2, lowCount: 1, uncertainCount: 0,
      low: [{ text: 'Low contrast body', ratio: 2.1, threshold: 4.5, largeText: false }], uncertain: [],
    }] };
    const findings = contrastFindings(report, deck);
    expect(findings).toEqual([expect.objectContaining({
      rule: 'contrast', severity: 'warning', basis: 'heuristic', slideIndex: 0, line: 5,
      title: 'Text contrast below the WCAG 2.2 AA sampled threshold (1 sample)', why: expect.stringContaining('2.1:1'), suggestion: expect.stringContaining('4.5:1'),
    })]);
  });

  it('reports gradient/image/transparency uncertainty as a warning, never as a pass', () => {
    const report: ContrastReport = { slides: [{
      slideIndex: 0, sampled: 3, lowCount: 0, uncertainCount: 3,
      low: [], uncertain: [{ text: 'On a gradient', reason: 'a gradient or background image' }],
    }] };
    const findings = contrastFindings(report, deck);
    expect(findings).toEqual([expect.objectContaining({
      rule: 'contrast', basis: 'heuristic', title: 'Contrast cannot be verified automatically on this slide',
      why: expect.stringContaining('a gradient or background image'),
    })]);
    expect(findings[0].why).toContain('reported as uncertainty rather than a pass');
  });

  it('validates contrast report payloads from the iframe message', () => {
    const report: ContrastReport = { slides: [{
      slideIndex: 0, sampled: 1, lowCount: 1, uncertainCount: 0,
      low: [{ text: 'x', ratio: 2, threshold: 4.5, largeText: false }], uncertain: [],
    }] };
    expect(isContrastReport(report)).toBe(true);
    expect(isContrastReport({ slides: [{ ...report.slides[0], low: [{ text: 'x' }] }] })).toBe(false);
    expect(isContrastReport({ slides: 'nope' })).toBe(false);
  });
});

describe('default contrast warning summary', () => {
  it('aggregates sampled, low and uncertain counts across slides', () => {
    const summary = summarizeContrast({ slides: [
      { slideIndex: 0, sampled: 4, lowCount: 1, uncertainCount: 0, low: [], uncertain: [] },
      { slideIndex: 1, sampled: 2, lowCount: 2, uncertainCount: 1, low: [], uncertain: [] },
    ] });
    expect(summary).toEqual({ slides: 2, sampled: 6, low: 3, uncertain: 1, lowSlides: 2, uncertainSlides: 1 });
  });
});
