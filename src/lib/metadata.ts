import { parseDocument } from 'yaml';

export const DECK_METADATA_FIELDS = [
  'title',
  'subtitle',
  'date',
  'location',
  'speakers',
  'lang',
  'durationMinutes',
  'closingTitle',
  'closingPrompt',
  'contactEmail',
  'contactUrl',
  'presentationUrl',
  'socialLinks',
] as const;

export type DeckMetadataField = (typeof DECK_METADATA_FIELDS)[number];

export interface DeckMetadata {
  title?: string;
  subtitle?: string;
  date?: string;
  location?: string;
  speakers?: string;
  lang?: string;
  durationMinutes?: number;
  closingTitle?: string;
  closingPrompt?: string;
  contactEmail?: string;
  contactUrl?: string;
  presentationUrl?: string;
  socialLinks?: string;
}

export interface FrontMatterBlock {
  /** YAML between the delimiters, without the `---` lines. */
  yaml: string;
  /** Offset of the opening delimiter line. */
  start: number;
  /** Offset immediately after the closing delimiter line and its newline. */
  end: number;
  eol: '\n' | '\r\n';
}

export class DeckMetadataError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DeckMetadataError';
  }
}

const STRING_FIELDS: Exclude<DeckMetadataField, 'durationMinutes'>[] = [
  'title',
  'subtitle',
  'date',
  'location',
  'speakers',
  'lang',
  'closingTitle',
  'closingPrompt',
  'contactEmail',
  'contactUrl',
  'presentationUrl',
  'socialLinks',
];

function scalarString(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

/** Find the leading YAML front-matter block without splitting slide content. */
export function findFrontMatter(source: string): FrontMatterBlock | null {
  const bom = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const firstBreak = source.indexOf('\n', bom);
  if (firstBreak === -1) return null;
  const firstEol: '\n' | '\r\n' = source[firstBreak - 1] === '\r' ? '\r\n' : '\n';
  const firstLine = source.slice(bom, firstBreak - (firstEol === '\r\n' ? 1 : 0));
  if (firstLine.trim() !== '---') return null;

  let position = firstBreak + 1;
  const yamlStart = position;
  while (position <= source.length) {
    const lineBreak = source.indexOf('\n', position);
    const lineEnd = lineBreak === -1 ? source.length : lineBreak;
    const hasCr = source[lineEnd - 1] === '\r';
    const line = source.slice(position, hasCr ? lineEnd - 1 : lineEnd);
    if (line.trim() === '---' || line.trim() === '...') {
      return {
        yaml: source.slice(yamlStart, position),
        start: bom,
        end: lineBreak === -1 ? source.length : lineBreak + 1,
        eol: firstEol,
      };
    }
    if (lineBreak === -1) break;
    position = lineBreak + 1;
  }
  return null;
}

/** Read only known metadata keys; unknown YAML remains untouched in the source. */
export function parseDeckMetadata(yamlText: string): DeckMetadata {
  if (!yamlText.trim()) return {};
  let document;
  try {
    document = parseDocument(yamlText, { prettyErrors: false });
  } catch {
    return {};
  }
  if (document.errors.length > 0) return {};

  const metadata: DeckMetadata = {};
  for (const field of STRING_FIELDS) {
    const value = scalarString(document.get(field));
    if (value !== undefined) metadata[field] = value;
  }
  const duration = document.get('durationMinutes');
  if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
    metadata.durationMinutes = duration;
  } else if (typeof duration === 'string' && duration.trim() !== '') {
    const numeric = Number(duration);
    if (Number.isFinite(numeric) && numeric > 0) metadata.durationMinutes = numeric;
  }
  return metadata;
}

export function parseDeckMetadataFromSource(source: string): DeckMetadata {
  const block = findFrontMatter(source);
  return block ? parseDeckMetadata(block.yaml) : {};
}

export type DeckMetadataUpdate = Partial<Record<DeckMetadataField, string | null>>;

/**
 * Apply targeted metadata edits without dropping unknown front matter.
 * Empty strings/`null` remove a field. Unknown keys and YAML comments survive.
 */
export function updateDeckMetadata(
  source: string,
  updates: DeckMetadataUpdate,
): { markdown: string; changed: boolean } {
  const block = findFrontMatter(source);
  const existingYaml = block?.yaml ?? '';
  let document;
  try {
    document = parseDocument(existingYaml, { prettyErrors: false });
  } catch (error) {
    throw new DeckMetadataError('The front matter is not valid YAML and was not changed.', { cause: error });
  }
  if (document.errors.length > 0) {
    throw new DeckMetadataError('The front matter is not valid YAML and was not changed.');
  }

  let changed = false;
  const entries = Object.entries(updates) as [DeckMetadataField, string | null | undefined][];
  for (const [field, raw] of entries) {
    const desired = raw == null ? '' : raw.trim();
    const current = document.get(field);
    const isScalar = current === null || ['string', 'number', 'boolean'].includes(typeof current);
    if (!isScalar && document.has(field)) {
      // Do not delete or serialise an array/map through a flat settings form.
      if (desired !== '') {
        throw new DeckMetadataError(`The ${field} field is not a simple text value. Edit that YAML directly; Deck settings left it unchanged.`);
      }
      continue;
    }
    if (desired === '') {
      if (document.has(field)) {
        document.delete(field);
        changed = true;
      }
      continue;
    }
    if (field === 'durationMinutes') {
      const numeric = Number(desired);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        throw new DeckMetadataError('Duration must be a positive number of minutes.');
      }
      if (current !== numeric) {
        document.set(field, numeric);
        changed = true;
      }
    } else if (current !== desired) {
      document.set(field, desired);
      changed = true;
    }
  }
  if (!changed) return { markdown: source, changed: false };

  const yaml = document.toString().replace(/\r?\n$/, '');
  if (!block) {
    const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
    const rest = source.slice(bom.length).replace(/^\n+/, '');
    return {
      markdown: `${bom}---\n${yaml}\n---\n\n${rest}`,
      changed: true,
    };
  }
  const eol = block.eol;
  const yamlWithEol = yaml.replace(/\n/g, eol);
  const closing = `---${eol}`;
  return {
    markdown: `${source.slice(0, block.start)}---${eol}${yamlWithEol}${eol}${closing}${source.slice(block.end)}`,
    changed: true,
  };
}
