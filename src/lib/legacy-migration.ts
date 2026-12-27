import { parseDocument } from 'yaml';
import { parseDeckMetadata } from './metadata';
import { buildClosingSlideMarkdown, buildTitleSlideMarkdown } from './insertions';
import type { DeckMetadata } from './metadata';

export type MigrationWarningKind = 'converted' | 'lossy' | 'unsupported';

export interface MigrationWarning {
  kind: MigrationWarningKind;
  message: string;
  count?: number;
}

export interface LegacyMigrationResult {
  markdown: string;
  changed: boolean;
  warnings: MigrationWarning[];
  stats: {
    directives: number;
    supportSections: number;
    revealMarkers: number;
    generatedSlides: number;
  };
}

export class LegacyMigrationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LegacyMigrationError';
  }
}

type SupportKind = 'notes' | 'resources' | 'script';
interface SupportBuckets {
  notes: string[];
  resources: string[];
  script: string[];
}
interface ConvertedFragment {
  body: string[];
  support: SupportBuckets;
}
interface LegacyDirective {
  name: string;
  args: string;
  rawName: string;
}

const SECTION_TARGET: Record<string, SupportKind> = {
  note: 'notes',
  notes: 'notes',
  'speaker-note': 'notes',
  'speaker-notes': 'notes',
  resource: 'resources',
  resources: 'resources',
  reference: 'resources',
  references: 'resources',
  script: 'script',
  scripts: 'script',
};

const PROGRESSIVE_MODIFIERS = new Set(['on-click', 'off-click']);
const BUILTIN_MARP_THEMES = new Set(['default', 'gaia', 'uncover']);
const LEGACY_FLAG_KEYS = [
  'titleSlide',
  'titleSlideNumber',
  'titleSlideQr',
  'titleSlideQrUrl',
  'closingSlide',
  'closingSlideNumber',
  'Language',
  'slideWidth',
  'slideHeight',
  'themeStylesheet',
  'captionsProvider',
  'captionsSource',
  'editorialHints',
  'warnSpelledOutAnd',
  'warnLongHeadings',
  'warnBulletPunctuation',
] as const;

const LEGACY_LANGUAGE_CODES: Record<string, string> = {
  afrikaans: 'af', albanian: 'sq', arabic: 'ar', bengali: 'bn', bulgarian: 'bg',
  catalan: 'ca', chinese: 'zh', croatian: 'hr', czech: 'cs', danish: 'da',
  dutch: 'nl', english: 'en', estonian: 'et', finnish: 'fi', french: 'fr',
  german: 'de', greek: 'el', hebrew: 'he', hindi: 'hi', hungarian: 'hu',
  icelandic: 'is', indonesian: 'id', irish: 'ga', italian: 'it', japanese: 'ja',
  korean: 'ko', latvian: 'lv', lithuanian: 'lt', norwegian: 'no', persian: 'fa',
  polish: 'pl', portuguese: 'pt', romanian: 'ro', russian: 'ru', serbian: 'sr',
  slovak: 'sk', slovenian: 'sl', spanish: 'es', swedish: 'sv', thai: 'th',
  turkish: 'tr', ukrainian: 'uk', vietnamese: 'vi', welsh: 'cy',
};

function emptySupport(): SupportBuckets {
  return { notes: [], resources: [], script: [] };
}

function emptyFragment(): ConvertedFragment {
  return { body: [], support: emptySupport() };
}

function normalizeDashCharacters(name: string): string {
  return name.toLowerCase().replace(/[\u00ad\u2010-\u2015\u2212]/g, '-');
}

function canonicalDirectiveName(name: string): string {
  const normalized = normalizeDashCharacters(name);
  const column = /^(column-(?:left|right))(?:-[0-9.]+(?:px|%|rem|vw)?)?$/.exec(normalized);
  return column ? column[1] : normalized;
}

function isSectionDirective(name: string): boolean {
  return Object.hasOwn(SECTION_TARGET, canonicalDirectiveName(name));
}

function parseDirectiveLine(trimmed: string): LegacyDirective | null {
  if (trimmed === '::' || !trimmed.startsWith('::')) return null;
  const normalizedLine = trimmed.replace(/[\u00ad\u2010-\u2015\u2212]/g, '-');
  const match = /^::([a-z0-9%][a-z0-9%_-]*)(?:\s+(.+))?$/i.exec(normalizedLine);
  if (!match) return null;
  return {
    name: canonicalDirectiveName(match[1]),
    rawName: match[1],
    args: (match[2] ?? '').trim(),
  };
}

function fenceMarker(line: string): string | null {
  const match = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
  return match ? match[1] : null;
}

function closesFence(line: string, fence: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith(fence[0].repeat(fence.length))
    && trimmed.replace(new RegExp(`^${fence[0] === '`' ? '`' : '~'}+`), '').trim() === '';
}

function normalizeSlides(lines: string[][]): string[] {
  return lines.map(linesForSlide => linesForSlide.join('\n').replace(/^\n+|\n+$/g, ''));
}

/**
 * Split legacy content at top-level `---` lines. Unlike a regex split this
 * understands fenced code and legacy `::` blocks with internal separators.
 */
function splitLegacySlides(content: string): string[] {
  const lines = content.split('\n');
  const slides: string[][] = [[]];
  const stack: string[] = [];
  let fence: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (fence) {
      slides[slides.length - 1].push(line);
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    const openedFence = fenceMarker(line);
    if (openedFence) {
      fence = openedFence;
      slides[slides.length - 1].push(line);
      continue;
    }
    const directive = parseDirectiveLine(trimmed);
    if (directive) {
      stack.push(directive.name);
      slides[slides.length - 1].push(line);
      continue;
    }
    if (trimmed === '::') {
      if (stack.length > 0) stack.pop();
      slides[slides.length - 1].push(line);
      continue;
    }
    if (trimmed === '---' && (stack.length === 0 || stack.every(isSectionDirective))) {
      slides.push([]);
      stack.length = 0;
      continue;
    }
    slides[slides.length - 1].push(line);
  }
  return normalizeSlides(slides);
}

function gatherBlock(lines: string[], startIndex: number): {
  payload: string[];
  nextIndex: number;
  closed: boolean;
} {
  const payload: string[] = [];
  let depth = 1;
  let fence: string | null = null;
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (fence) {
      payload.push(line);
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    const openedFence = fenceMarker(line);
    if (openedFence) {
      fence = openedFence;
      payload.push(line);
      continue;
    }
    if (trimmed === '::') {
      depth -= 1;
      if (depth === 0) return { payload, nextIndex: index + 1, closed: true };
      payload.push(line);
      continue;
    }
    if (parseDirectiveLine(trimmed)) depth += 1;
    payload.push(line);
  }
  return { payload, nextIndex: lines.length, closed: false };
}


function splitInternalSections(lines: string[]): string[][] {
  const sections: string[][] = [[]];
  let fence: string | null = null;
  for (const line of lines) {
    if (fence) {
      sections[sections.length - 1].push(line);
      if (closesFence(line, fence)) fence = null;
      continue;
    }
    const opened = fenceMarker(line);
    if (opened) fence = opened;
    if (line.trim() === '---') {
      if (!opened) sections.push([]);
      continue;
    }
    sections[sections.length - 1].push(line);
  }
  return sections;
}

function quoteLines(lines: string[]): string[] {
  const trimmed = [...lines];
  while (trimmed[0]?.trim() === '') trimmed.shift();
  while (trimmed[trimmed.length - 1]?.trim() === '') trimmed.pop();
  return trimmed.map(line => (line.trim() ? `> ${line}` : '>'));
}

function fencedBlock(language: string, payload: string[]): string[] {
  const content = [...payload];
  while (content[0]?.trim() === '') content.shift();
  while (content[content.length - 1]?.trim() === '') content.pop();
  const longest = Math.max(2, ...content.map(line => (/^`+/.exec(line.trim())?.[0].length ?? 0)));
  const fence = '`'.repeat(longest + 1);
  return [`${fence}${language}`, ...content, fence];
}

function hasProgressiveModifier(args: string): boolean {
  return args.split(/\s+/).some(arg => PROGRESSIVE_MODIFIERS.has(arg.toLowerCase()));
}

function stripRevealMarkers(lines: string[], addWarning: (kind: MigrationWarningKind, message: string) => void): { lines: string[]; removed: number } {
  let removed = 0;
  let fence: string | null = null;
  const output = lines.map(line => {
    if (fence) {
      if (closesFence(line, fence)) fence = null;
      return line;
    }
    const opened = fenceMarker(line);
    if (opened) {
      fence = opened;
      return line;
    }
    const withoutBlockMarker = line.replace(
      /^(\s*(?:>\s*)?(?:\|\s*)?(?:[-*+]\s+|\d+[.)]\s+)?(?:#{1,6}\s+)?)(?:\[>{1,2}|\[<{1,2})\]\s+/,
      (_match, prefix: string) => {
        removed += 1;
        return prefix;
      },
    );
    const withoutInline = withoutBlockMarker.replace(/\{>{1,2}([^{}\n]+)\}/g, (_match, text: string) => {
      removed += 1;
      return text;
    }).replace(/\{<{1,2}([^{}\n]+)\}/g, (_match, text: string) => {
      removed += 1;
      return text;
    });
    return withoutInline;
  });
  if (removed > 0) {
    addWarning('lossy', 'Removed legacy progressive-reveal markers. The content is now visible in normal reading order.');
  }
  return { lines: output, removed };
}

function collectWarnings() {
  const warnings: MigrationWarning[] = [];
  const add = (kind: MigrationWarningKind, message: string): void => {
    const existing = warnings.find(warning => warning.kind === kind && warning.message === message);
    if (existing) existing.count = (existing.count ?? 1) + 1;
    else warnings.push({ kind, message });
  };
  return { warnings, add };
}

function convertLegacyBody(
  lines: string[],
  add: (kind: MigrationWarningKind, message: string) => void,
  stats: LegacyMigrationResult['stats'],
): ConvertedFragment {
  const result = emptyFragment();
  let activeSection: SupportKind | null = null;
  let index = 0;
  let fence: string | null = null;

  const target = (): string[] => activeSection ? result.support[activeSection] : result.body;
  const emitLines = (output: string[]): void => {
    target().push(...output);
  };
  const emit = (fragment: ConvertedFragment): void => {
    target().push(...fragment.body);
    for (const kind of ['notes', 'resources', 'script'] as SupportKind[]) {
      result.support[kind].push(...fragment.support[kind]);
    }
  };

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();
    if (fence) {
      target().push(line);
      if (closesFence(line, fence)) fence = null;
      index += 1;
      continue;
    }
    const openedFence = fenceMarker(line);
    if (openedFence) {
      fence = openedFence;
      target().push(line);
      index += 1;
      continue;
    }

    const label = /^(Note|Resources|Script):\s*$/i.exec(trimmed);
    if (label) {
      const key = label[1].toLowerCase();
      activeSection = key === 'note' ? 'notes' : key === 'resources' ? 'resources' : 'script';
      stats.supportSections += 1;
      add('converted', 'Converted legacy Note:/Resources:/Script: sections to labelled HTML support comments.');
      index += 1;
      continue;
    }
    if (trimmed === '::') {
      // A stray close marker must not leak into the converted source.
      add('unsupported', 'Removed a stray legacy :: closing marker.');
      index += 1;
      continue;
    }

    const directive = parseDirectiveLine(trimmed);
    if (!directive) {
      target().push(line);
      index += 1;
      continue;
    }

    const block = gatherBlock(lines, index);
    index = block.nextIndex;
    stats.directives += 1;
    if (!block.closed) {
      add('lossy', `Legacy ::${directive.rawName} was not closed. Its content was converted to the end of the slide.`);
    }
    if (hasProgressiveModifier(directive.args)) {
      add('lossy', `The legacy reveal modifier on ::${directive.rawName} was removed; the content is always visible.`);
    }

    const section = SECTION_TARGET[directive.name];
    if (section) {
      const inner = convertLegacyBody(block.payload, add, stats);
      const text = inner.body.join('\n').trim();
      if (text) result.support[section].push(text);
      stats.supportSections += 1;
      add('converted', 'Converted legacy ::notes/::resources/::script blocks to labelled HTML support comments.');
      continue;
    }

    const unwrap = (): void => {
      const inner = convertLegacyBody(block.payload, add, stats);
      emit(inner);
    };

    switch (directive.name) {
      case 'mermaid': {
        const source = block.payload.join('\n');
        emitLines(fencedBlock('mermaid', block.payload));
        add('converted', 'Converted legacy ::mermaid blocks to native Mermaid code fences.');
        if (!/^\s*accTitle\s*:/m.test(source) || !/^\s*accDescr(?:\s*:|\s*\{)/m.test(source)) {
          add('lossy', 'A converted Mermaid diagram has no accTitle/accDescr. Add a meaningful title and description so its image alternative is useful.');
        }
        break;
      }
      case 'code': {
        const language = directive.args.split(/\s+/).filter(Boolean).find(arg => !arg.includes(':')
          && !PROGRESSIVE_MODIFIERS.has(arg.toLowerCase())) ?? '';
        emitLines(fencedBlock(language, block.payload));
        add('converted', 'Converted legacy ::code blocks to native fenced code blocks.');
        break;
      }
      case 'quote':
      case 'callout': {
        const inner = convertLegacyBody(block.payload, add, stats);
        emit({ body: quoteLines(inner.body), support: inner.support });
        if (directive.name === 'quote') {
          add('lossy', 'Converted legacy ::quote to a Markdown blockquote; its old pull-quote styling is not carried over.');
        } else {
          add('lossy', 'Converted legacy ::callout to a Markdown blockquote; its old callout styling is not carried over.');
        }
        break;
      }
      case 'table': {
        const inner = convertLegacyBody(block.payload, add, stats);
        emit(inner);
        add('converted', 'Unwrapped legacy ::table blocks to native Markdown tables.');
        break;
      }
      case 'center': {
        const inner = convertLegacyBody(block.payload, add, stats);
        emit(inner);
        add('lossy', 'Removed legacy ::center alignment; the content is kept.');
        break;
      }
      case 'large':
      case 'small': {
        const inner = convertLegacyBody(block.payload, add, stats);
        emit(inner);
        add('lossy', `Removed legacy ::${directive.name} text sizing; the content is kept.`);
        break;
      }
      case 'step': {
        const inner = convertLegacyBody(block.payload, add, stats);
        emit(inner);
        add('lossy', 'Removed a legacy ::step reveal group; its content is always visible.');
        break;
      }
      case 'big-stat':
      case 'figure':
      case 'media-left':
      case 'media-right':
      case 'split-left':
      case 'split-right':
      case 'image-hero': {
        const parts = splitInternalSections(block.payload);
        for (const part of parts) {
          const inner = convertLegacyBody(part, add, stats);
          emit(inner);
          if (inner.body.length) emitLines(['']);
        }
        add('lossy', `Flattened legacy ::${directive.name} into reading order; its old side-by-side styling is not carried over.`);
        break;
      }
      case 'svg': {
        const inner = convertLegacyBody(block.payload, add, stats);
        emit(inner);
        add('lossy', 'Removed the legacy ::svg figure wrapper; its content is kept. Raw SVG markup will not render because Marp Live disables raw HTML.');
        break;
      }
      case 'iframe': {
        const raw = block.payload.join('\n').trim();
        const url = /https?:\/\/[^\s<>()]+/i.exec(raw)?.[0];
        if (url) emitLines([`[Open the linked page](${url})`]);
        const remaining = raw.replace(url ?? '', '').trim();
        if (remaining) emitLines(remaining.split('\n'));
        add('unsupported', 'Removed a legacy ::iframe embed. A plain link is kept; iframe embeds are not enabled in the sandbox.');
        break;
      }
      case 'slide-bg': {
        add('unsupported', 'Omitted a legacy ::slide-bg background SVG layer. It was decorative and hidden from assistive technology; add a supported theme background if needed.');
        break;
      }
      default: {
        add('unsupported', `Unknown legacy directive ::${directive.rawName} was removed; its content is kept.`);
        unwrap();
        break;
      }
    }
  }
  return result;
}

function renderSupportComment(kind: SupportKind, blocks: string[]): string {
  return `<!-- ${kind}:\n${blocks.map(block => block.trim()).filter(Boolean).join('\n\n')}\n-->`;
}

function renderSlide(fragment: ConvertedFragment): string {
  const parts: string[] = [];
  const body = fragment.body.join('\n').replace(/^\n+|\n+$/g, '');
  if (body.trim()) parts.push(body);
  for (const kind of ['notes', 'resources', 'script'] as SupportKind[]) {
    const blocks = fragment.support[kind].map(block => block.trim()).filter(Boolean);
    if (blocks.length) parts.push(renderSupportComment(kind, blocks));
  }
  return parts.join('\n\n');
}

export interface MigrationDiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

/** A bounded, line-based diff for the opt-in legacy conversion preview. */
export function diffMigrationLines(before: string, after: string): MigrationDiffLine[] {
  const a = before.replace(/\r\n/g, '\n').split('\n');
  const b = after.replace(/\r\n/g, '\n').split('\n');
  const n = a.length;
  const m = b.length;
  if (n * m > 2_500_000) {
    let prefix = 0;
    while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < n - prefix && suffix < m - prefix
      && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix += 1;
    return [
      ...a.slice(0, prefix).map(text => ({ kind: 'same' as const, text })),
      ...a.slice(prefix, n - suffix).map(text => ({ kind: 'removed' as const, text })),
      ...b.slice(prefix, m - suffix).map(text => ({ kind: 'added' as const, text })),
      ...a.slice(n - suffix).map(text => ({ kind: 'same' as const, text })),
    ];
  }
  const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j]
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const result: MigrationDiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ kind: 'same', text: a[i] });
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      result.push({ kind: 'removed', text: a[i] });
      i += 1;
    } else {
      result.push({ kind: 'added', text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    result.push({ kind: 'removed', text: a[i] });
    i += 1;
  }
  while (j < m) {
    result.push({ kind: 'added', text: b[j] });
    j += 1;
  }
  return result;
}

interface FrontMatterConversion {
  yaml: string;
  metadata: DeckMetadata;
  changed: boolean;
  titleSlideEnabled: boolean;
  closingSlideEnabled: boolean;
  titleSlideNumber: number;
  closingSlideNumber: number;
}

function convertFrontMatter(
  yamlText: string,
  add: (kind: MigrationWarningKind, message: string) => void,
): FrontMatterConversion {
  let document;
  try {
    document = parseDocument(yamlText, { prettyErrors: false });
  } catch (error) {
    throw new LegacyMigrationError('The legacy deck has invalid YAML front matter and was not converted.', { cause: error });
  }
  if (document.errors.length > 0) {
    throw new LegacyMigrationError('The legacy deck has invalid YAML front matter and was not converted.');
  }

  const has = (key: string): boolean => document.has(key);
  const getBoolean = (key: string): boolean => {
    const value = document.get(key);
    return value === true || value === 'true' || value === 'yes';
  };
  const titleSlideEnabled = getBoolean('titleSlide');
  const closingSlideEnabled = getBoolean('closingSlide');
  const titleSlideNumber = Number(document.get('titleSlideNumber'));
  const closingSlideNumber = Number(document.get('closingSlideNumber'));

  // Warn before removing fields, so presence checks still see the legacy keys.
  if (has('titleSlideQr') || has('titleSlideQrUrl')) {
    add('unsupported', 'A legacy title-slide QR option was removed; Marp Live does not generate QR codes. Add a QR image manually if needed.');
  }
  if (has('slideWidth') || has('slideHeight')) {
    add('lossy', 'Removed legacy slideWidth/slideHeight fields. Use a Marp size preset or theme CSS for custom dimensions.');
  }
  if (has('themeStylesheet')) {
    add('unsupported', 'Removed themeStylesheet. External CSS is not loaded by Marp Live; use a trusted Marp theme or style front matter.');
  }
  for (const key of ['captionsProvider', 'captionsSource', 'editorialHints', 'warnSpelledOutAnd', 'warnLongHeadings', 'warnBulletPunctuation']) {
    if (has(key)) add('unsupported', `Removed the legacy ${key} setting; live captions and editorial-hint settings are not part of Marp Live.`);
  }
  if (/^color[A-Z][A-Za-z]*\s*:/m.test(yamlText)) {
    add('unsupported', 'Legacy color override fields were preserved in front matter but are not interpreted by Marp Live. Use Marp style front matter or a theme for colours.');
  }
  const theme = document.get('theme');
  if (typeof theme === 'string' && theme && !BUILTIN_MARP_THEMES.has(theme.toLowerCase())) {
    add('unsupported', `The legacy theme “${theme}” is not a built-in Marp Core theme. Use default, gaia or uncover, or supply a compatible theme stylesheet.`);
  }

  const language = document.get('Language');
  if (language !== undefined) {
    const name = String(language).trim();
    const code = LEGACY_LANGUAGE_CODES[name.toLowerCase()]
      ?? (/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(name) ? name : null);
    if (has('lang')) {
      add('converted', 'Removed the legacy Language alias because lang is already set.');
    } else if (code) {
      document.set('lang', code);
      add('converted', 'Mapped the legacy Language field to a BCP 47 lang value.');
    } else {
      add('unsupported', `Could not map the legacy Language value “${name}” to a BCP 47 code. Set a lang value in Deck settings.`);
    }
  }

  if (has('publishedUrl') && !has('presentationUrl')) {
    const published = document.get('publishedUrl');
    if (typeof published === 'string' && published.trim()) {
      document.set('presentationUrl', published.trim());
      add('converted', 'Mapped legacy publishedUrl to presentationUrl.');
    }
  }

  let changed = false;
  for (const key of [...LEGACY_FLAG_KEYS, 'publishedUrl']) {
    if (has(key)) {
      document.delete(key);
      changed = true;
    }
  }

  return {
    yaml: document.toString().replace(/\n$/, ''),
    metadata: parseDeckMetadata(document.toString()),
    changed,
    titleSlideEnabled,
    closingSlideEnabled,
    titleSlideNumber,
    closingSlideNumber,
  };
}

function spliceGeneratedSlides(
  slides: string[],
  metadata: DeckMetadata,
  titleSlideEnabled: boolean,
  closingSlideEnabled: boolean,
  titleSlideNumber: number,
  closingSlideNumber: number,
): string[] {
  const result = [...slides];
  if (titleSlideEnabled) {
    const position = Number.isInteger(titleSlideNumber) && titleSlideNumber >= 1
      ? Math.min(titleSlideNumber - 1, result.length)
      : 0;
    result.splice(position, 0, buildTitleSlideMarkdown(metadata));
  }
  if (closingSlideEnabled) {
    let position: number;
    if (Number.isInteger(closingSlideNumber) && closingSlideNumber > 0) position = Math.min(closingSlideNumber - 1, result.length);
    else if (Number.isInteger(closingSlideNumber) && closingSlideNumber < 0) position = Math.max(0, result.length + closingSlideNumber);
    else position = result.length;
    result.splice(position, 0, buildClosingSlideMarkdown(metadata));
  }
  return result;
}

/**
 * Opt-in conversion of decks written for the legacy Markdown Slides Editor.
 * Native Marp-authored input is returned byte-for-byte. Every removed style or
 * unsupported construct is reported; slide content is not silently dropped.
 */
export function migrateLegacyDeck(source: string): LegacyMigrationResult {
  const hadBom = source.startsWith('\uFEFF');
  const bodySource = hadBom ? source.slice(1) : source;
  const hadCRLF = bodySource.includes('\r\n');
  const normalized = bodySource.replace(/\r\n/g, '\n');
  const { warnings, add } = collectWarnings();
  const stats: LegacyMigrationResult['stats'] = {
    directives: 0,
    supportSections: 0,
    revealMarkers: 0,
    generatedSlides: 0,
  };

  const lf = normalized;
  let frontMatterYaml: string | null = null;
  let bodyStart = 0;
  let frontMatterBlockEnd = 0;
  if (lf.startsWith('---\n')) {
    const close = lf.indexOf('\n---\n', 4);
    const closeAtEnd = lf.endsWith('\n---') ? lf.indexOf('\n---', 4) : -1;
    const end = close !== -1 ? close + 5 : closeAtEnd !== -1 ? closeAtEnd + 4 : -1;
    if (end !== -1) {
      frontMatterYaml = lf.slice(4, close !== -1 ? close : closeAtEnd);
      frontMatterBlockEnd = end;
      bodyStart = end;
    }
  }

  let metadata: DeckMetadata = frontMatterYaml ? parseDeckMetadata(frontMatterYaml) : {};
  let frontMatterChanged = false;
  let convertedYaml = frontMatterYaml ?? '';
  let titleSlideEnabled = false;
  let closingSlideEnabled = false;
  let titleSlideNumber = NaN;
  let closingSlideNumber = NaN;

  if (frontMatterYaml !== null) {
    const converted = convertFrontMatter(frontMatterYaml, add);
    convertedYaml = converted.yaml;
    metadata = converted.metadata;
    frontMatterChanged = converted.changed;
    titleSlideEnabled = converted.titleSlideEnabled;
    closingSlideEnabled = converted.closingSlideEnabled;
    titleSlideNumber = converted.titleSlideNumber;
    closingSlideNumber = converted.closingSlideNumber;
    if (titleSlideEnabled) {
      stats.generatedSlides += 1;
      add('converted', 'Generated an explicit Markdown title slide from legacy metadata. The legacy auto-generated title slide was removed.');
    }
    if (closingSlideEnabled) {
      stats.generatedSlides += 1;
      add('converted', 'Generated an explicit Markdown closing slide from legacy metadata. The legacy auto-generated closing slide was removed.');
    }
  }

  const body = lf.slice(bodyStart);
  const rawSlides = splitLegacySlides(body);
  const convertedSlides: string[] = [];
  for (const rawSlide of rawSlides) {
    if (!rawSlide.trim()) continue;
    const fragment = convertLegacyBody(rawSlide.split('\n'), add, stats);
    const stripped = stripRevealMarkers(renderSlide(fragment).split('\n'), add);
    stats.revealMarkers += stripped.removed;
    convertedSlides.push(stripped.lines.join('\n').trim());
  }
  const finalSlides = spliceGeneratedSlides(
    convertedSlides,
    metadata,
    titleSlideEnabled,
    closingSlideEnabled,
    titleSlideNumber,
    closingSlideNumber,
  );
  const hasChanges = frontMatterChanged
    || stats.directives > 0
    || stats.supportSections > 0
    || stats.revealMarkers > 0
    || stats.generatedSlides > 0;
  if (!hasChanges) return { markdown: source, changed: false, warnings, stats };

  let output = '';
  if (frontMatterYaml !== null) {
    output += frontMatterChanged
      ? `---\n${convertedYaml}\n---\n`
      : lf.slice(0, frontMatterBlockEnd);
    if (finalSlides.length) output += `\n${finalSlides.join('\n\n---\n\n')}\n`;
    // Preserve a lone trailing newline only when input had none; a final
    // newline is conventional Markdown and makes the preview reliable.
    if (!output.endsWith('\n')) output += '\n';
  } else {
    output = `${finalSlides.join('\n\n---\n\n')}\n`;
  }
  if (bodyStart === 0 && frontMatterYaml === null && normalized.trim() === '') output = source;

  const eolOutput = hadCRLF ? output.replace(/\n/g, '\r\n') : output;
  const markdown = hadBom ? `\uFEFF${eolOutput}` : eolOutput;
  return { markdown, changed: markdown !== source, warnings, stats };
}
