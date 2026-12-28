/** Runtime-only presentation appearance. This is never written to Markdown or layout preferences. */
export const PRESENTATION_APPEARANCE_VALUES = ['original', 'light', 'dark', 'enhanced'] as const;
export type PresentationAppearance = (typeof PRESENTATION_APPEARANCE_VALUES)[number];

export const DEFAULT_PRESENTATION_APPEARANCE: PresentationAppearance = 'original';

export function isPresentationAppearance(value: unknown): value is PresentationAppearance {
  return typeof value === 'string' && (PRESENTATION_APPEARANCE_VALUES as readonly string[]).includes(value);
}
