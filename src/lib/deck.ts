import type { DeckMetadata } from './metadata';

export interface DeckToken {
  type: string;
  tag?: string;
  map?: [number, number] | null;
  content?: string;
  attrs?: [string, string][] | null;
  markup?: string;
  info?: string;
  children?: DeckToken[];
}

export interface DeckHeading {
  level: number;
  text: string;
  line: number;
}

export interface DeckSlide {
  index: number;
  startLine: number;
  endLine: number;
  contentLine: number;
  title: string;
  headings: DeckHeading[];
  notes: string[];
  resources: string[];
  script: string[];
}

export interface DeckOutline {
  title: string;
  slides: DeckSlide[];
  metadata: DeckMetadata;
}

export interface SupportSections {
  notes: string[];
  resources: string[];
  script: string[];
}

/**
 * Split Marp's non-directive HTML comments into presenter support sections.
 * `notes:`/`resources:`/`script:` labels are optional; unlabelled comments
 * retain the original behaviour and count as speaker notes.
 */
export function splitSupportComments(comments: string[]): SupportSections {
  const sections: SupportSections = { notes: [], resources: [], script: [] };
  for (const comment of comments) {
    const trimmed = comment.trim();
    if (!trimmed) continue;
    const match = /^(notes?|speaker notes?|resources?|references?|scripts?)\s*:\s*([\s\S]*)$/i.exec(trimmed);
    if (!match) {
      sections.notes.push(trimmed);
      continue;
    }
    const label = match[1].toLowerCase();
    const text = match[2].trim();
    if (!text) continue;
    const target = label.startsWith('note') || label.startsWith('speaker')
      ? sections.notes
      : label.startsWith('resource') || label.startsWith('reference')
        ? sections.resources
        : sections.script;
    target.push(text);
  }
  return sections;
}

function inlineText(token: DeckToken | undefined): string {
  if (!token) return '';
  if (!token.children?.length) return (token.content ?? '').replace(/\s+/g, ' ').trim();

  return token.children
    .map(child => {
      if (child.type === 'image') return child.content ?? '';
      if (child.type === 'softbreak' || child.type === 'hardbreak') return ' ';
      if (child.children?.length) return inlineText(child);
      if (child.type.startsWith('html_')) return '';
      return child.content ?? '';
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Turn Marp's per-slide Markdown-It tokens into the workspace outline.
 * Slide boundaries and heading source lines come from Marp's maps, so fenced
 * separators/front matter/comments cannot be mistaken for real slide breaks.
 */
export function buildDeckOutline(
  slideTokens: DeckToken[][],
  comments: string[][] = [],
  markdownLineCount = 1,
  metadata: DeckMetadata = {},
): DeckOutline {
  const lineCount = Math.max(1, markdownLineCount);
  const slides: DeckSlide[] = slideTokens.map((tokens, index) => {
    const slideOpen = tokens.find(token => token.type === 'marpit_slide_open' && token.map);
    let startLine = slideOpen?.map?.[0] ?? 0;
    let contentLine = Number.POSITIVE_INFINITY;
    const headings: DeckHeading[] = [];

    for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
      const token = tokens[tokenIndex];

      if (token.map && !token.type.startsWith('marpit_') && token.type !== 'front_matter') {
        contentLine = Math.min(contentLine, token.map[0]);
      }

      if (token.type !== 'heading_open') continue;
      const inline = tokens
        .slice(tokenIndex + 1, tokenIndex + 4)
        .find(candidate => candidate.type === 'inline');
      const text = inlineText(inline);
      if (!text) continue;
      headings.push({
        level: Number.parseInt(token.tag?.slice(1) ?? '1', 10) || 1,
        text,
        line: token.map?.[0] ?? startLine,
      });
    }

    if (!Number.isFinite(contentLine)) contentLine = headings[0]?.line ?? startLine;
    if (!Number.isFinite(startLine)) startLine = contentLine;

    const support = splitSupportComments(comments[index] ?? []);
    return {
      index,
      startLine,
      endLine: startLine,
      contentLine,
      title: headings[0]?.text ?? '',
      headings,
      notes: support.notes,
      resources: support.resources,
      script: support.script,
    };
  });

  slides.forEach((slide, index) => {
    const nextStart = slides[index + 1]?.startLine;
    slide.endLine = nextStart === undefined
      ? Math.max(slide.startLine, lineCount - 1)
      : Math.max(slide.startLine, nextStart - 1);
  });

  return {
    title: metadata.title?.trim() || slides[0]?.headings[0]?.text || 'Untitled deck',
    slides,
    metadata,
  };
}

/** Find the Marp slide that owns a zero-based Markdown source line. */
export function getSlideIndexForLine(deck: DeckOutline, line: number): number {
  let found = 0;
  for (let index = 0; index < deck.slides.length; index++) {
    if (line >= deck.slides[index].startLine) found = index;
    else break;
  }
  return found;
}

/** Prefer the first heading; otherwise jump to the first content or slide start. */
export function getSlideJumpLine(slide: DeckSlide): number {
  return slide.headings[0]?.line ?? slide.contentLine ?? slide.startLine;
}
