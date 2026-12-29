/**
 * Rendered-slide geometry heuristics. These do not replace human review:
 * the measurements describe boxes only, not reading order, overlap or contrast.
 */
export const LAYOUT_NEAR_EDGE_THRESHOLD = 0.92;
export const LAYOUT_NEAR_RIGHT_THRESHOLD = 0.97;
export const LAYOUT_DENSE_HEIGHT_THRESHOLD = 0.82;
export const LAYOUT_OVERFLOW_TOLERANCE_PX = 1;

export interface SlideLayoutMeasurement {
  slideIndex: number;
  scrollWidth: number;
  scrollHeight: number;
  clientWidth: number;
  clientHeight: number;
  /** Union of rendered content-box bounds, relative to the slide box (0–1). */
  contentBottomRatio: number;
  contentRightRatio: number;
  contentHeightRatio: number;
}

export type LayoutWarningKind = 'overflow' | 'dense';

export interface LayoutWarning {
  slideIndex: number;
  kind: LayoutWarningKind;
  detail: string;
}

/**
 * Classify measured slide geometry.
 *
 * `overflow` means the browser reports content larger than the fixed slide box.
 * `dense` is a heuristic when content reaches near the edge without overflowing.
 * We deliberately do not flag by character count, font size or guess at overlap.
 */
export function classifyLayout(measurements: SlideLayoutMeasurement[]): LayoutWarning[] {
  const warnings: LayoutWarning[] = [];
  for (const metric of measurements) {
    const widthOverflow = metric.scrollWidth > metric.clientWidth + LAYOUT_OVERFLOW_TOLERANCE_PX;
    const heightOverflow = metric.scrollHeight > metric.clientHeight + LAYOUT_OVERFLOW_TOLERANCE_PX;
    if (widthOverflow || heightOverflow) {
      const parts: string[] = [];
      if (heightOverflow) parts.push(`${metric.scrollHeight}px of rendered content in a ${metric.clientHeight}px-high slide`);
      if (widthOverflow) parts.push(`${metric.scrollWidth}px of rendered content in a ${metric.clientWidth}px-wide slide`);
      warnings.push({
        slideIndex: metric.slideIndex,
        kind: 'overflow',
        detail: `Content extends beyond the slide: ${parts.join('; ')}.`,
      });
      continue;
    }
    const nearBottom = metric.contentBottomRatio >= LAYOUT_NEAR_EDGE_THRESHOLD;
    const nearRight = metric.contentRightRatio >= LAYOUT_NEAR_RIGHT_THRESHOLD;
    const denseHeight = metric.contentHeightRatio >= LAYOUT_DENSE_HEIGHT_THRESHOLD;
    if (nearBottom || nearRight || denseHeight) {
      const reasons: string[] = [];
      if (denseHeight) reasons.push(`content fills ${Math.round(metric.contentHeightRatio * 100)}% of the slide height`);
      if (nearBottom) reasons.push(`content reaches ${Math.round(metric.contentBottomRatio * 100)}% of the slide height`);
      if (nearRight) reasons.push(`content reaches ${Math.round(metric.contentRightRatio * 100)}% of the slide width`);
      warnings.push({
        slideIndex: metric.slideIndex,
        kind: 'dense',
        detail: `Geometry heuristic: ${reasons.join('; ')}. It may look crowded or clip with a different theme.`,
      });
    }
  }
  return warnings.sort((a, b) => a.slideIndex - b.slideIndex);
}

export function isSlideLayoutMeasurement(value: unknown): value is SlideLayoutMeasurement {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  const numeric = ['slideIndex', 'scrollWidth', 'scrollHeight', 'clientWidth', 'clientHeight', 'contentBottomRatio', 'contentRightRatio', 'contentHeightRatio'];
  return numeric.every(key => typeof item[key] === 'number' && Number.isFinite(item[key] as number));
}
