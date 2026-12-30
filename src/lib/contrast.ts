import { getSlideJumpLine } from './deck';
import type { DeckOutline } from './deck';
import type { ReviewFinding } from './review';

/** Rendered text samples measured in the authored slide DOM only. */
export interface ContrastLowSample {
  text: string;
  ratio: number;
  threshold: number;
  largeText: boolean;
}

export interface ContrastUncertainSample {
  text: string;
  reason: string;
}

export interface ContrastSlideReport {
  slideIndex: number;
  sampled: number;
  lowCount: number;
  uncertainCount: number;
  low: ContrastLowSample[];
  uncertain: ContrastUncertainSample[];
}

export interface ContrastReport {
  slides: ContrastSlideReport[];
}

export function isContrastReport(value: unknown): value is ContrastReport {
  if (!value || typeof value !== 'object') return false;
  const slides = (value as { slides?: unknown }).slides;
  if (!Array.isArray(slides)) return false;
  return slides.every(item => {
    if (!item || typeof item !== 'object') return false;
    const slide = item as Partial<ContrastSlideReport>;
    return Number.isInteger(slide.slideIndex)
      && typeof slide.sampled === 'number'
      && typeof slide.lowCount === 'number'
      && typeof slide.uncertainCount === 'number'
      && Array.isArray(slide.low)
      && Array.isArray(slide.uncertain)
      && slide.low.every(sample => !!sample && typeof sample.text === 'string'
        && typeof sample.ratio === 'number' && typeof sample.threshold === 'number'
        && typeof sample.largeText === 'boolean')
      && slide.uncertain.every(sample => !!sample && typeof sample.text === 'string'
        && typeof sample.reason === 'string');
  });
}

export function srgbChannel(value: number): number {
  const normalized = Math.max(0, Math.min(255, value)) / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(rgb: [number, number, number]): number {
  return 0.2126 * srgbChannel(rgb[0]) + 0.7152 * srgbChannel(rgb[1]) + 0.0722 * srgbChannel(rgb[2]);
}

/** WCAG contrast-ratio formula. This is a measurement, not a conformance verdict. */
export function contrastRatio(foreground: [number, number, number], background: [number, number, number]): number {
  const light = Math.max(relativeLuminance(foreground), relativeLuminance(background));
  const dark = Math.min(relativeLuminance(foreground), relativeLuminance(background));
  return (light + 0.05) / (dark + 0.05);
}

function shortText(value: string, max = 70): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
}

/**
 * Turn rendered-style measurements into review warnings. A low ratio is a
 * heuristic sample; uncertainty is never a pass. No finding means "no sampled
 * low-contrast text", not "the deck meets WCAG".
 */

export interface ContrastSummary {
  slides: number;
  sampled: number;
  low: number;
  uncertain: number;
  lowSlides: number;
  uncertainSlides: number;
}

/** Aggregate the existing sampled contrast report without turning samples into a conformance verdict. */
export function summarizeContrast(report: ContrastReport): ContrastSummary {
  let sampled = 0;
  let low = 0;
  let uncertain = 0;
  let lowSlides = 0;
  let uncertainSlides = 0;
  for (const slide of report.slides) {
    sampled += slide.sampled;
    low += slide.lowCount;
    uncertain += slide.uncertainCount;
    if (slide.lowCount > 0) lowSlides += 1;
    if (slide.uncertainCount > 0) uncertainSlides += 1;
  }
  return { slides: report.slides.length, sampled, low, uncertain, lowSlides, uncertainSlides };
}

export function contrastFindings(report: ContrastReport, deck: DeckOutline): ReviewFinding[] {
  const findings: ReviewFinding[] = [];
  for (const slide of report.slides) {
    const sourceSlide = deck.slides[slide.slideIndex];
    const sourceLine = sourceSlide ? getSlideJumpLine(sourceSlide) : 0;
    if (slide.lowCount > 0) {
      const sample = slide.low[0];
      const sampleText = sample ? `“${shortText(sample.text)}” measured ${sample.ratio}:1 (target ${sample.threshold}:1)` : `${slide.lowCount} text samples were below their target`;
      findings.push({
        id: `contrast-low-${slide.slideIndex}`,
        rule: 'contrast',
        severity: 'warning',
        basis: 'heuristic',
        slideIndex: slide.slideIndex,
        line: sourceLine,
        title: `Text contrast below the WCAG 2.2 AA sampled threshold (${slide.lowCount} sample${slide.lowCount === 1 ? '' : 's'})`,
        why: `${sampleText}. This is a computed-style sample of authored slide text, not a complete WCAG evaluation. Bold/large-text thresholds and sampling are approximate.`,
        suggestion: 'Increase text/background contrast or adjust the theme, then re-check preview, presentation and exported HTML. Aim for at least 4.5:1 for normal text and 3:1 for large text; verify visually. In presentation mode, Light or Dark \u2014 enhanced contrast (AAA target) is also available without changing the source.',
      });
    }
    if (slide.uncertainCount > 0) {
      const sample = slide.uncertain[0];
      const reason = sample?.reason ? shortText(sample.reason) : 'background complexity';
      findings.push({
        id: `contrast-uncertain-${slide.slideIndex}`,
        rule: 'contrast',
        severity: 'warning',
        basis: 'heuristic',
        slideIndex: slide.slideIndex,
        line: sourceLine,
        title: 'Contrast cannot be verified automatically on this slide',
        why: `${slide.uncertainCount} text sample${slide.uncertainCount === 1 ? '' : 's'} sit on or inherit ${reason}. Gradients, images, transparency, overlays and custom CSS can make a calculated colour ratio wrong, so this is reported as uncertainty rather than a pass.`,
        suggestion: 'Check text contrast manually in the preview, presentation mode and exported HTML, or use a flat solid background for the affected text. The editor chrome is evaluated separately.',
      });
    }
  }
  return findings;
}
