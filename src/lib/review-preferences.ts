export const REVIEW_IGNORED_STORAGE_KEY = 'marp-live:review-ignored:v1';
export const REVIEW_IGNORED_LIMIT = 500;

/** Keep only plausible, non-empty finding ids; ignore/restore is local only. */
export function normalizeIgnoredReviewIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!id || id.length > 240 || seen.has(id)) continue;
    seen.add(id);
    if (seen.size >= REVIEW_IGNORED_LIMIT) break;
  }
  return [...seen];
}

export function loadIgnoredReviewIds(): string[] {
  try {
    const stored = globalThis.localStorage?.getItem(REVIEW_IGNORED_STORAGE_KEY);
    return stored ? normalizeIgnoredReviewIds(JSON.parse(stored)) : [];
  } catch {
    return [];
  }
}

export function saveIgnoredReviewIds(ids: string[]): boolean {
  try {
    globalThis.localStorage?.setItem(REVIEW_IGNORED_STORAGE_KEY, JSON.stringify(normalizeIgnoredReviewIds(ids)));
    return true;
  } catch {
    return false;
  }
}
