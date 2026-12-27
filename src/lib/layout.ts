export type WorkspacePane = 'editor' | 'preview' | 'support';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface LayoutPreferences {
  editorPercent: number;
  outlineOpen: boolean;
  mobilePane: WorkspacePane;
  themePreference: ThemePreference;
  spellcheck: boolean;
}

export const LAYOUT_STORAGE_KEY = 'marp-live:layout:v1';
export const EDITOR_WIDTH_MIN = 30;
export const EDITOR_WIDTH_MAX = 70;

export const DEFAULT_LAYOUT: LayoutPreferences = {
  editorPercent: 50,
  outlineOpen: false,
  mobilePane: 'editor',
  themePreference: 'system',
  spellcheck: true,
};

const PANES: WorkspacePane[] = ['editor', 'preview', 'support'];
const THEMES: ThemePreference[] = ['system', 'light', 'dark'];

export function normalizeLayoutPreferences(value: unknown): LayoutPreferences {
  const source = typeof value === 'object' && value !== null
    ? value as Partial<Record<keyof LayoutPreferences, unknown>>
    : {};
  const editorPercent = typeof source.editorPercent === 'number' && Number.isFinite(source.editorPercent)
    ? Math.min(EDITOR_WIDTH_MAX, Math.max(EDITOR_WIDTH_MIN, Math.round(source.editorPercent)))
    : DEFAULT_LAYOUT.editorPercent;

  return {
    editorPercent,
    outlineOpen: typeof source.outlineOpen === 'boolean' ? source.outlineOpen : DEFAULT_LAYOUT.outlineOpen,
    mobilePane: PANES.includes(source.mobilePane as WorkspacePane)
      ? source.mobilePane as WorkspacePane
      : DEFAULT_LAYOUT.mobilePane,
    themePreference: THEMES.includes(source.themePreference as ThemePreference)
      ? source.themePreference as ThemePreference
      : DEFAULT_LAYOUT.themePreference,
    spellcheck: typeof source.spellcheck === 'boolean'
      ? source.spellcheck
      : DEFAULT_LAYOUT.spellcheck,
  };
}

/** Layout is stored separately from deck Markdown; failures are non-fatal. */
export function loadLayoutPreferences(): LayoutPreferences {
  try {
    const stored = globalThis.localStorage?.getItem(LAYOUT_STORAGE_KEY);
    return stored ? normalizeLayoutPreferences(JSON.parse(stored)) : { ...DEFAULT_LAYOUT };
  } catch {
    return { ...DEFAULT_LAYOUT };
  }
}

export function saveLayoutPreferences(preferences: LayoutPreferences): boolean {
  try {
    globalThis.localStorage?.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}
