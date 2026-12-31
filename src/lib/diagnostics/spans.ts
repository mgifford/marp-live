import type { DiagnosticSourceSpan } from './contract';

export function lineStartOffsets(markdown: string): number[] {
  const starts = [0];
  for (let index = 0; index < markdown.length; index += 1) {
    if (markdown[index] === '\n') starts.push(index + 1);
  }
  return starts;
}

export function lineAtOffset(offset: number, lineStarts: number[]): number {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if ((lineStarts[middle] ?? 0) <= offset) low = middle + 1;
    else high = middle - 1;
  }
  return Math.max(0, high);
}

export function sourceLineSpan(line: number, markdown: string, lineStarts: number[]): DiagnosticSourceSpan {
  const clamped = Math.min(Math.max(0, line), Math.max(0, lineStarts.length - 1));
  const startOffset = lineStarts[clamped] ?? 0;
  let endOffset = lineStarts[clamped + 1] ?? markdown.length;
  if (endOffset > startOffset && markdown[endOffset - 1] === '\n') endOffset -= 1;
  if (endOffset > startOffset && markdown[endOffset - 1] === '\r') endOffset -= 1;
  return {
    startLine: clamped,
    endLine: clamped,
    startOffset,
    endOffset: Math.max(startOffset, endOffset),
  };
}
