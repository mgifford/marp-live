/** Runtime-only presentation appearance. This is never written to Markdown or layout preferences. */
export const PRESENTATION_APPEARANCE_VALUES = ['original', 'light', 'light-enhanced', 'dark', 'dark-enhanced'] as const;
export type PresentationAppearance = (typeof PRESENTATION_APPEARANCE_VALUES)[number];

export const DEFAULT_PRESENTATION_APPEARANCE: PresentationAppearance = 'original';
export const LEGACY_PRESENTATION_APPEARANCE = 'enhanced' as const;
/** The old value was a dark palette. Preserve that visual meaning when normalizing old links/state. */
export const LEGACY_PRESENTATION_APPEARANCE_VALUE: PresentationAppearance = 'dark-enhanced';

export const PRESENTATION_APPEARANCE_OPTIONS: readonly { value: PresentationAppearance; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: 'light', label: 'Light' },
  { value: 'light-enhanced', label: 'Light — enhanced contrast (AAA target)' },
  { value: 'dark', label: 'Dark' },
  { value: 'dark-enhanced', label: 'Dark — enhanced contrast (AAA target)' },
];

export function isPresentationAppearance(value: unknown): value is PresentationAppearance {
  return typeof value === 'string' && (PRESENTATION_APPEARANCE_VALUES as readonly string[]).includes(value);
}

/** Parse a current value or the legacy `enhanced` alias; return null for anything else. */
export function parsePresentationAppearance(value: unknown): PresentationAppearance | null {
  if (value === LEGACY_PRESENTATION_APPEARANCE) return LEGACY_PRESENTATION_APPEARANCE_VALUE;
  return isPresentationAppearance(value) ? value : null;
}

export function normalizePresentationAppearance(value: unknown, fallback: PresentationAppearance = DEFAULT_PRESENTATION_APPEARANCE): PresentationAppearance {
  return parsePresentationAppearance(value) ?? fallback;
}

export function presentationAppearanceLabel(value: PresentationAppearance): string {
  return PRESENTATION_APPEARANCE_OPTIONS.find(option => option.value === value)?.label ?? value;
}
