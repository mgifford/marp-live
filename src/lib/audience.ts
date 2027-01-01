import { DEFAULT_PRESENTATION_APPEARANCE, normalizePresentationAppearance, parsePresentationAppearance } from './presentation-appearance';
import type { PresentationAppearance } from './presentation-appearance';
import { removePresentationState } from './presentation-sync';

export const AUDIENCE_SESSION_VERSION = 1;
export const AUDIENCE_SESSIONS_STORAGE_KEY = 'marp-live:audience-sessions:v1';
export const AUDIENCE_SESSION_LIMIT = 8;

/** A deliberately immutable snapshot shared with a clean same-origin audience window. */
export interface AudienceSession {
  version: typeof AUDIENCE_SESSION_VERSION;
  id: string;
  title: string;
  markdown: string;
  appearance: PresentationAppearance;
  createdAt: number;
  /** Optional project asset set retained for relative images in the snapshot. */
  assetSetId?: string;
}

export interface AudienceLocation {
  sessionId: string | null;
  /** Zero-based index, or null when absent/invalid. */
  slideIndex: number | null;
  /** Explicit URL appearance or null when absent/invalid. */
  appearance: PresentationAppearance | null;
  problem: string;
}

function freshId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function createAudienceSession(
  markdown: string,
  title: string,
  appearance: PresentationAppearance = DEFAULT_PRESENTATION_APPEARANCE,
  options: { id?: string; now?: number; assetSetId?: string } = {},
): AudienceSession {
  return {
    version: AUDIENCE_SESSION_VERSION,
    id: options.id ?? freshId(),
    title: title.trim() || 'Untitled deck',
    markdown,
    appearance: normalizePresentationAppearance(appearance),
    createdAt: options.now ?? Date.now(),
    ...(options.assetSetId?.trim() ? { assetSetId: options.assetSetId.trim() } : {}),
  };
}

export function isAudienceSession(value: unknown): value is AudienceSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as Partial<AudienceSession>;
  return session.version === AUDIENCE_SESSION_VERSION
    && typeof session.id === 'string' && session.id.length > 0
    && typeof session.title === 'string'
    && typeof session.markdown === 'string'
    && typeof session.createdAt === 'number' && Number.isFinite(session.createdAt)
    && parsePresentationAppearance(session.appearance) !== null
    && (session.assetSetId === undefined || (typeof session.assetSetId === 'string' && session.assetSetId.length > 0));
}

function readSessions(): AudienceSession[] {
  try {
    const raw = globalThis.localStorage?.getItem(AUDIENCE_SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isAudienceSession)
      .map(session => ({ ...session, appearance: normalizePresentationAppearance(session.appearance) }))
      .slice(0, AUDIENCE_SESSION_LIMIT);
  } catch {
    return [];
  }
}

export function loadAudienceSessions(): AudienceSession[] {
  return readSessions();
}

export function loadAudienceSession(id: string): AudienceSession | null {
  return readSessions().find(session => session.id === id) ?? null;
}

/** Save a snapshot and keep only the most recent bounded sessions on this origin. */
export function saveAudienceSession(session: AudienceSession): boolean {
  if (!isAudienceSession(session)) return false;
  try {
    const previous = readSessions();
    const sessions = [session, ...previous.filter(item => item.id !== session.id)]
      .slice(0, AUDIENCE_SESSION_LIMIT);
    globalThis.localStorage?.setItem(AUDIENCE_SESSIONS_STORAGE_KEY, JSON.stringify(sessions));
    const kept = new Set(sessions.map(item => item.id));
    for (const dropped of previous) {
      if (!kept.has(dropped.id)) removePresentationState(dropped.id);
    }
    return true;
  } catch {
    return false;
  }
}

/** Build the canonical page path, including the deployment base path. */
export function buildAudienceUrl(
  baseHref: string,
  sessionId: string,
  slideIndex = 0,
  appearance: PresentationAppearance = DEFAULT_PRESENTATION_APPEARANCE,
): string {
  const url = new URL('audience/', new URL(baseHref, 'https://example.invalid'));
  url.searchParams.set('session', sessionId);
  if (appearance !== DEFAULT_PRESENTATION_APPEARANCE) url.searchParams.set('appearance', appearance);
  url.hash = `slide=${Math.max(0, Math.trunc(slideIndex)) + 1}`;
  return url.href;
}

/**
 * Accept canonical ?session=…#slide=N, an optional #slide=N/ plain #N index,
 * and an optional appearance query/hash value. Only valid values are returned.
 */
export function parseAudienceLocation(location: Pick<Location, 'search' | 'hash'>): AudienceLocation {
  const query = new URLSearchParams(location.search);
  const hashText = location.hash.replace(/^#/, '');
  const hashQuery = new URLSearchParams(hashText);
  const sessionId = query.get('session')?.trim() || null;
  const hashIndex = /^[0-9]+$/.test(hashText) ? hashText : null;
  const rawSlide = hashQuery.get('slide') ?? hashIndex ?? query.get('slide');
  let slideIndex: number | null = null;
  let problem = '';
  if (rawSlide !== null) {
    const parsed = Number(rawSlide);
    if (Number.isInteger(parsed) && parsed >= 1) slideIndex = parsed - 1;
    else problem = 'The slide link is not valid; showing slide 1.';
  }
  const rawAppearance = query.get('appearance') ?? hashQuery.get('appearance');
  let appearance: PresentationAppearance | null = null;
  if (rawAppearance !== null) {
    const parsedAppearance = parsePresentationAppearance(rawAppearance);
    if (parsedAppearance) appearance = parsedAppearance;
    else problem = `${problem} The appearance link is not recognised; the session setting is used.`.trim();
  }
  return { sessionId, slideIndex, appearance, problem };
}

/** Update only the state-bearing URL parts, leaving the deployment path intact. */
export function updateAudienceUrl(
  currentHref: string,
  sessionId: string,
  slideIndex: number,
  appearance: PresentationAppearance,
  replace: (url: string) => void,
): void {
  const url = new URL(currentHref);
  url.searchParams.set('session', sessionId);
  if (appearance === DEFAULT_PRESENTATION_APPEARANCE) url.searchParams.delete('appearance');
  else url.searchParams.set('appearance', appearance);
  url.hash = `slide=${Math.max(0, Math.trunc(slideIndex)) + 1}`;
  replace(`${url.pathname}${url.search}${url.hash}`);
}

/** Build the presenter window path, also under the deployment base path. */
export function buildPresenterUrl(
  baseHref: string,
  sessionId: string,
  slideIndex = 0,
  appearance: PresentationAppearance = DEFAULT_PRESENTATION_APPEARANCE,
): string {
  const url = new URL('presenter/', new URL(baseHref, 'https://example.invalid'));
  url.searchParams.set('session', sessionId);
  if (appearance !== DEFAULT_PRESENTATION_APPEARANCE) url.searchParams.set('appearance', appearance);
  url.hash = `slide=${Math.max(0, Math.trunc(slideIndex)) + 1}`;
  return url.href;
}
