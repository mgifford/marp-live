import { parseDocument } from 'yaml';
import { findFrontMatter } from './metadata';

export type DeckPagination = 'inherit' | 'on' | 'off';

export interface DeckDesignSelection {
  /** The theme named in front matter, or the Marp default fallback. */
  theme: string;
  /** A Marp theme size preset (e.g. 16:9), or '' for the theme's default. */
  size: string;
  pagination: DeckPagination;
}

export interface DeckDesignUpdate {
  theme?: string;
  size?: string;
  pagination?: DeckPagination;
}

export class DeckDesignError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DeckDesignError';
  }
}

function scalarText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}

function parseYaml(yamlText: string, action: string) {
  let document;
  try {
    document = parseDocument(yamlText, { prettyErrors: false });
  } catch (error) {
    throw new DeckDesignError(`${action} The front matter is not valid YAML.`, { cause: error });
  }
  if (document.errors.length > 0) {
    throw new DeckDesignError(`${action} The front matter is not valid YAML.`);
  }
  return document;
}

function assertScalar(document: ReturnType<typeof parseDocument>, field: string): void {
  if (!document.has(field)) return;
  const value = document.get(field);
  if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
    throw new DeckDesignError(`The ${field} field is not a simple text value. Edit the front matter directly.`);
  }
}

function paginationFrom(value: unknown): DeckPagination {
  if (value === true || value === 'true') return 'on';
  if (value === false || value === 'false') return 'off';
  return 'inherit';
}

/** Read the front-matter design directives without interpreting other YAML. */
export function readDeckDesign(source: string): DeckDesignSelection {
  const block = findFrontMatter(source);
  if (!block) return { theme: 'default', size: '', pagination: 'inherit' };
  const document = parseYaml(block.yaml, 'The deck design could not be read.');
  assertScalar(document, 'theme');
  assertScalar(document, 'size');
  const theme = scalarText(document.get('theme'));
  const size = scalarText(document.get('size'));
  const pagination = document.has('paginate') ? paginationFrom(document.get('paginate')) : 'inherit';
  return {
    theme: theme || 'default',
    size: size || '',
    pagination,
  };
}

/** Return only the directives whose selected value differs from the current one. */
export function diffDeckDesign(current: DeckDesignSelection, next: DeckDesignSelection): DeckDesignUpdate | null {
  const update: DeckDesignUpdate = {};
  if (next.theme !== current.theme) update.theme = next.theme;
  if (next.size !== current.size) update.size = next.size;
  if (next.pagination !== current.pagination) update.pagination = next.pagination;
  return Object.keys(update).length > 0 ? update : null;
}

/**
 * Apply explicit Marp design directives to front matter. Unknown keys, comments,
 * non-target fields and EOL style are retained; the markdown body is untouched.
 */
export function updateDeckDesign(
  source: string,
  update: DeckDesignUpdate,
): { markdown: string; changed: boolean } {
  const block = findFrontMatter(source);
  const document = parseYaml(block?.yaml ?? '', 'The deck design was not changed.');
  assertScalar(document, 'theme');
  assertScalar(document, 'size');
  let changed = false;

  if (update.theme !== undefined) {
    const desired = update.theme.trim();
    const current = scalarText(document.get('theme'));
    if (!desired) throw new DeckDesignError('A theme name is required.');
    if (current !== desired) {
      document.set('theme', desired);
      changed = true;
    }
  }

  if (update.size !== undefined) {
    const desired = update.size.trim();
    if (desired) {
      if (document.get('size') !== desired) {
        document.set('size', desired);
        changed = true;
      }
    } else if (document.has('size')) {
      document.delete('size');
      changed = true;
    }
  }

  if (update.pagination !== undefined) {
    if (update.pagination === 'inherit') {
      if (document.has('paginate')) {
        document.delete('paginate');
        changed = true;
      }
    } else {
      const desired = update.pagination === 'on';
      if (document.get('paginate') !== desired) {
        document.set('paginate', desired);
        changed = true;
      }
    }
  }

  if (!changed) return { markdown: source, changed: false };
  const yaml = document.toString().replace(/\r?\n$/, '');

  if (!block) {
    const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
    const rest = source.slice(bom.length).replace(/^\n+/, '');
    return { markdown: `${bom}---\n${yaml}\n---\n\n${rest}`, changed: true };
  }

  const eol = block.eol;
  const yamlWithEol = yaml.replace(/\n/g, eol);
  return {
    markdown: `${source.slice(0, block.start)}---${eol}${yamlWithEol}${eol}---${eol}${source.slice(block.end)}`,
    changed: true,
  };
}
