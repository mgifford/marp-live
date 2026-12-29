import { describe, expect, it } from 'vitest';
import { classifyLayout, isSlideLayoutMeasurement } from '../layout-check';
import type { SlideLayoutMeasurement } from '../layout-check';

function metric(overrides: Partial<SlideLayoutMeasurement> = {}): SlideLayoutMeasurement {
  return {
    slideIndex: 0,
    scrollWidth: 1280,
    scrollHeight: 720,
    clientWidth: 1280,
    clientHeight: 720,
    contentBottomRatio: 0.67,
    contentRightRatio: 0.88,
    contentHeightRatio: 0.34,
    ...overrides,
  };
}

describe('rendered slide layout heuristics', () => {
  it('does not warn for ordinary short content', () => {
    expect(classifyLayout([metric()])).toEqual([]);
  });

  it('reports height and width overflow from browser measurements', () => {
    const width = classifyLayout([metric({ scrollWidth: 1300 })]);
    expect(width).toEqual([expect.objectContaining({ kind: 'overflow', detail: expect.stringContaining('1300px') })]);
    const height = classifyLayout([metric({ slideIndex: 2, scrollHeight: 3319 })]);
    expect(height).toEqual([expect.objectContaining({ slideIndex: 2, kind: 'overflow', detail: expect.stringContaining('3319px') })]);
  });

  it('labels near-edge and dense geometry as a heuristic, never a failure claim', () => {
    const findings = classifyLayout([
      metric({ slideIndex: 0, contentBottomRatio: 0.93 }),
      metric({ slideIndex: 1, contentHeightRatio: 0.85 }),
      metric({ slideIndex: 2, contentRightRatio: 0.98 }),
      metric({ slideIndex: 3, contentBottomRatio: 0.91 }),
    ]);
    expect(findings.map(finding => [finding.slideIndex, finding.kind])).toEqual([[0, 'dense'], [1, 'dense'], [2, 'dense']]);
    expect(findings.every(finding => finding.detail.includes('Geometry heuristic'))).toBe(true);
  });

  it('validates measurement records from the iframe message', () => {
    expect(isSlideLayoutMeasurement(metric())).toBe(true);
    expect(isSlideLayoutMeasurement({ ...metric(), scrollHeight: '720' })).toBe(false);
    expect(isSlideLayoutMeasurement(null)).toBe(false);
  });
});
