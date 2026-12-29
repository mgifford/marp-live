import type { DeckToken } from './deck';

type CommentToken = DeckToken & {
  meta?: { marpitCommentParsed?: string; marpitParsedDirectives?: Record<string, unknown> };
};

function isRenderRelevantComment(token: CommentToken): boolean {
  if (token.meta?.marpitCommentParsed === 'directive') return true;
  if (token.meta?.marpitCommentParsed === 'marp-fitting-header') return true;
  return (token.content ?? '').trim().toLowerCase() === 'fit';
}

function lineStarts(markdown: string): number[] {
  const starts = [0];
  for (let index = 0; index < markdown.length; index += 1) {
    if (markdown[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

type LocatedComment = { token: CommentToken; parentMap?: [number, number] | null };

function collectComments(tokens: DeckToken[], parentMap?: [number, number] | null, out: LocatedComment[] = []): LocatedComment[] {
  for (const token of tokens) {
    if (token.type === 'marpit_comment') out.push({ token: token as CommentToken, parentMap });
    if (token.children?.length) collectComments(token.children, token.map ?? parentMap, out);
  }
  return out;
}

/**
 * Public audience/source projection: remove speaker-only comments (notes,
 * resources, scripts and unlabelled HTML comments) without changing rendered
 * content or Marp directives. Marp's own `fit` comment and parsed directives
 * are retained. Code fences are untouched because their comments are not
 * marpit_comment tokens.
 */
export function projectAudienceMarkdown(markdown: string, slideTokens: DeckToken[]): string {
  const starts = lineStarts(markdown);
  const lineStart = (line: number): number => starts[Math.min(Math.max(0, line), starts.length - 1)] ?? markdown.length;
  const removals: { start: number; end: number }[] = [];
  const seenInline = new Set<string>();
  for (const { token, parentMap } of collectComments(slideTokens)) {
    if (isRenderRelevantComment(token)) continue;
    if (token.map) {
      const start = lineStart(token.map[0]);
      const end = token.map[1] === undefined ? markdown.length : lineStart(token.map[1]);
      removals.push({ start, end });
    } else if (token.markup) {
      const searchStart = parentMap ? lineStart(parentMap[0]) : 0;
      const searchEnd = parentMap?.[1] === undefined ? markdown.length : lineStart(parentMap[1]);
      const marker = `${searchStart}:${token.markup}`;
      const at = markdown.indexOf(token.markup, searchStart);
      if (!seenInline.has(marker) && at >= 0 && at + token.markup.length <= searchEnd) {
        seenInline.add(marker);
        removals.push({ start: at, end: at + token.markup.length });
      }
    }
  }
  removals.sort((a, b) => a.start - b.start);
  let output = '';
  let cursor = 0;
  for (const removal of removals) {
    if (removal.start < cursor) continue;
    output += markdown.slice(cursor, removal.start);
    cursor = removal.end;
  }
  return output + markdown.slice(cursor);
}
