export const EXPORT_FILENAME_FALLBACK = 'untitled-deck';
const MAX_STEM_CODE_POINTS = 80;
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function cleanPart(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\p{Cc}<>:"/\\|?*]+/gu, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

/** Build a bounded, cross-platform-safe filename stem from optional title/date. */
export function safeExportStem(title: string, date = ''): string {
  const titlePart = cleanPart(title);
  const datePart = cleanPart(date);
  let stem = [titlePart, datePart].filter(Boolean).join('-') || EXPORT_FILENAME_FALLBACK;
  stem = Array.from(stem).slice(0, MAX_STEM_CODE_POINTS).join('').replace(/[.\-\s]+$/g, '');
  if (!stem) stem = EXPORT_FILENAME_FALLBACK;
  if (WINDOWS_RESERVED.test(stem)) stem = `deck-${stem}`;
  return stem;
}

export function exportFileName(title: string, date: string, extension: string, suffix = ''): string {
  const cleanExtension = extension.replace(/^\./, '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'txt';
  const cleanSuffix = cleanPart(suffix);
  return `${safeExportStem(title, date)}${cleanSuffix ? `-${cleanSuffix}` : ''}.${cleanExtension}`;
}
