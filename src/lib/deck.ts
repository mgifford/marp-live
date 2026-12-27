export interface DeckToken {
  type: string;
  tag?: string;
  map?: [number, number] | null;
  content?: string;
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
}

export interface DeckOutline {
  title: string;
  slides: DeckSlide[];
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
  markdownLineCount = 1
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

    return {
      index,
      startLine,
      endLine: startLine,
      contentLine,
      title: headings[0]?.text ?? '',
      headings,
      notes: (comments[index] ?? []).map(note => note.trim()).filter(Boolean),
    };
  });

  slides.forEach((slide, index) => {
    const nextStart = slides[index + 1]?.startLine;
    slide.endLine = nextStart === undefined
      ? Math.max(slide.startLine, lineCount - 1)
      : Math.max(slide.startLine, nextStart - 1);
  });

  return {
    title: slides[0]?.headings[0]?.text || 'Untitled deck',
    slides,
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
