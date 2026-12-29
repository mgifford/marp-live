export const PRESENTER_PREFERENCES_STORAGE_KEY = 'marp-live:presenter-preferences:v1';
export const PRESENTER_PANEL_IDS = ['current', 'next', 'notes', 'outline', 'timer'] as const;
export type PresenterPanelId = (typeof PRESENTER_PANEL_IDS)[number];

export interface PresenterPreferences {
  order: PresenterPanelId[];
  minimized: PresenterPanelId[];
  wide: PresenterPanelId[];
  locked: boolean;
  autoStart: boolean;
  durationMinutes: number;
}

export const DEFAULT_PRESENTER_PREFERENCES: PresenterPreferences = {
  order: [...PRESENTER_PANEL_IDS],
  minimized: [],
  wide: [],
  locked: false,
  autoStart: false,
  durationMinutes: 20,
};

function isPanelId(value: unknown): value is PresenterPanelId {
  return typeof value === 'string' && (PRESENTER_PANEL_IDS as readonly string[]).includes(value);
}

export function normalizePresenterPreferences(value: unknown): PresenterPreferences {
  const source = value && typeof value === 'object' ? value as Partial<Record<keyof PresenterPreferences, unknown>> : {};
  const requestedOrder = Array.isArray(source.order) ? source.order.filter(isPanelId) : [];
  const order = [...new Set(requestedOrder)];
  for (const id of PRESENTER_PANEL_IDS) if (!order.includes(id)) order.push(id);
  const panels = (input: unknown): PresenterPanelId[] => Array.isArray(input)
    ? [...new Set(input.filter(isPanelId))]
    : [];
  const duration = typeof source.durationMinutes === 'number' && Number.isFinite(source.durationMinutes)
    ? Math.max(1, Math.min(600, Math.round(source.durationMinutes)))
    : DEFAULT_PRESENTER_PREFERENCES.durationMinutes;
  return {
    order,
    minimized: panels(source.minimized),
    wide: panels(source.wide),
    locked: typeof source.locked === 'boolean' ? source.locked : DEFAULT_PRESENTER_PREFERENCES.locked,
    autoStart: typeof source.autoStart === 'boolean' ? source.autoStart : DEFAULT_PRESENTER_PREFERENCES.autoStart,
    durationMinutes: duration,
  };
}

export function loadPresenterPreferences(): PresenterPreferences {
  try {
    const stored = globalThis.localStorage?.getItem(PRESENTER_PREFERENCES_STORAGE_KEY);
    return stored ? normalizePresenterPreferences(JSON.parse(stored)) : { ...DEFAULT_PRESENTER_PREFERENCES, order: [...PRESENTER_PANEL_IDS], minimized: [], wide: [] };
  } catch {
    return { ...DEFAULT_PRESENTER_PREFERENCES, order: [...PRESENTER_PANEL_IDS], minimized: [], wide: [] };
  }
}

export function savePresenterPreferences(preferences: PresenterPreferences): boolean {
  try {
    globalThis.localStorage?.setItem(PRESENTER_PREFERENCES_STORAGE_KEY, JSON.stringify(normalizePresenterPreferences(preferences)));
    return true;
  } catch {
    return false;
  }
}

export function movePresenterPanel(order: PresenterPanelId[], id: PresenterPanelId, delta: number): PresenterPanelId[] {
  const from = order.indexOf(id);
  if (from < 0) return order;
  const to = Math.max(0, Math.min(order.length - 1, from + delta));
  if (to === from) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}
