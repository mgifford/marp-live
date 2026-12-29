import type { DeckMetadata } from './metadata';
import { findFrontMatter } from './metadata';

export interface InsertionResult {
  markdown: string;
  selectionStart: number;
  selectionEnd: number;
}

function clampSelection(markdown: string, start: number, end: number): { start: number; end: number } {
  const safeStart = Math.max(0, Math.min(start, markdown.length));
  const safeEnd = Math.max(safeStart, Math.min(end, markdown.length));
  return { start: safeStart, end: safeEnd };
}

function wrapInline(
  markdown: string,
  start: number,
  end: number,
  before: string,
  after: string,
  placeholder: string,
): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  const selected = markdown.slice(selection.start, selection.end) || placeholder;
  const newMarkdown = `${markdown.slice(0, selection.start)}${before}${selected}${after}${markdown.slice(selection.end)}`;
  return {
    markdown: newMarkdown,
    selectionStart: selection.start + before.length,
    selectionEnd: selection.start + before.length + selected.length,
  };
}

function insertBlock(
  markdown: string,
  start: number,
  end: number,
  block: string,
  selectStart: number,
  selectEnd: number,
): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  const before = markdown.slice(0, selection.start);
  const after = markdown.slice(selection.end);
  const leading = before.length === 0 || before.endsWith('\n\n')
    ? ''
    : before.endsWith('\n') ? '\n' : '\n\n';
  const trailing = after.length === 0 || after.startsWith('\n\n')
    ? ''
    : after.startsWith('\n') ? '\n' : '\n\n';
  return {
    markdown: `${before}${leading}${block}${trailing}${after}`,
    selectionStart: selection.start + leading.length + selectStart,
    selectionEnd: selection.start + leading.length + selectEnd,
  };
}

export function wrapBold(markdown: string, start: number, end: number): InsertionResult {
  return wrapInline(markdown, start, end, '**', '**', 'bold text');
}

export function wrapItalic(markdown: string, start: number, end: number): InsertionResult {
  return wrapInline(markdown, start, end, '*', '*', 'emphasis');
}

export function insertLink(markdown: string, start: number, end: number): InsertionResult {
  return wrapInline(markdown, start, end, '[', '](https://example.com)', 'link text');
}

export function insertImage(markdown: string, start: number, end: number): InsertionResult {
  return wrapInline(markdown, start, end, '![', '](https://example.com/image.jpg)', 'Describe the image');
}

export function insertInlineMath(markdown: string, start: number, end: number): InsertionResult {
  return wrapInline(markdown, start, end, '$', '$', 'E = mc^2');
}

export function applyHeading(markdown: string, start: number, end: number): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  const lineStart = markdown.lastIndexOf('\n', Math.max(0, selection.start - 1)) + 1;
  const nextBreak = markdown.indexOf('\n', selection.end);
  const lineEnd = nextBreak === -1 ? markdown.length : nextBreak;
  const line = markdown.slice(lineStart, lineEnd);
  const text = line.replace(/^\s{0,3}#{1,6}\s+/, '').trim() || 'Slide heading';
  const replacement = `## ${text}`;
  return {
    markdown: `${markdown.slice(0, lineStart)}${replacement}${markdown.slice(lineEnd)}`,
    selectionStart: lineStart + 3,
    selectionEnd: lineStart + 3 + text.length,
  };
}

export function applyBulletList(markdown: string, start: number, end: number): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  const lineStart = markdown.lastIndexOf('\n', Math.max(0, selection.start - 1)) + 1;
  const nextBreak = markdown.indexOf('\n', selection.end);
  const lineEnd = nextBreak === -1 ? markdown.length : nextBreak;
  const block = markdown.slice(lineStart, lineEnd);
  const empty = block.trim() === '';
  const formatted = (empty ? 'List item' : block)
    .split('\n')
    .map(line => {
      if (line.trim() === '') return line;
      const existing = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (existing) return `${existing[1]}- ${existing[2]}`;
      const indent = /^\s*/.exec(line)?.[0] ?? '';
      return `${indent}- ${line.trim()}`;
    })
    .join('\n');
  const textLength = formatted.length;
  return {
    markdown: `${markdown.slice(0, lineStart)}${formatted}${markdown.slice(lineEnd)}`,
    selectionStart: lineStart,
    selectionEnd: lineStart + textLength,
  };
}

export function insertSlideBreak(markdown: string, start: number, end: number): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  return {
    markdown: `${markdown.slice(0, selection.start)}\n---\n${markdown.slice(selection.end)}`,
    selectionStart: selection.start + 5,
    selectionEnd: selection.start + 5,
  };
}

function insertSupportComment(
  markdown: string,
  start: number,
  end: number,
  label: 'notes' | 'resources' | 'script',
  placeholder: string,
): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  const content = markdown.slice(selection.start, selection.end) || placeholder;
  const opening = `<!-- ${label}:\n`;
  const closing = '\n-->';
  const block = `${opening}${content}${closing}`;
  return insertBlock(markdown, selection.start, selection.end, block, opening.length, opening.length + content.length);
}

export function insertSpeakerNotes(markdown: string, start: number, end: number): InsertionResult {
  return insertSupportComment(markdown, start, end, 'notes', 'Speaker notes go here.');
}

export function insertResources(markdown: string, start: number, end: number): InsertionResult {
  return insertSupportComment(markdown, start, end, 'resources', '- [Reference title](https://example.com)');
}

export function insertScript(markdown: string, start: number, end: number): InsertionResult {
  return insertSupportComment(markdown, start, end, 'script', 'Add fuller delivery text here.');
}

export function insertCodeBlock(markdown: string, start: number, end: number): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  const content = markdown.slice(selection.start, selection.end) || 'code';
  const opening = '```\n';
  const block = `${opening}${content}\n${'`'.repeat(3)}`;
  return insertBlock(markdown, selection.start, selection.end, block, opening.length, opening.length + content.length);
}

export function insertMermaidDiagram(markdown: string, start: number, end: number): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  const content = markdown.slice(selection.start, selection.end) || 'flowchart LR\n  accTitle: Start to finish flow\n  accDescr: A start step points to an end step.\n  A[Start] --> B[End]';
  const opening = '```mermaid\n';
  const block = `${opening}${content}\n${'`'.repeat(3)}`;
  return insertBlock(markdown, selection.start, selection.end, block, opening.length, opening.length + content.length);
}

export function insertLayoutTemplate(markdown: string, start: number, end: number): InsertionResult {
  const selection = clampSelection(markdown, start, end);
  const block = '| Left column | Right column |\n| --- | --- |\n| First point | Second point |';
  const selectStart = block.indexOf('Left column');
  return insertBlock(markdown, selection.start, selection.end, block, selectStart, selectStart + 'Left column'.length);
}

function insertMarkdownTemplate(
  markdown: string,
  start: number,
  end: number,
  lines: string[],
  placeholder: string,
): InsertionResult {
  const block = lines.join('\n');
  const placeholderIndex = block.indexOf(placeholder);
  const selectStart = placeholderIndex >= 0 ? placeholderIndex : 0;
  return insertBlock(markdown, start, end, block, selectStart, selectStart + placeholder.length);
}

export function insertSectionTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '<!-- _class: lead -->',
    '',
    '## Section title',
    '',
    'A short introduction to this section.',
  ], 'Section title');
}

export function insertContentTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '## Slide title',
    '',
    'State the main point in one sentence.',
    '',
    '- First supporting point',
    '- Second supporting point',
  ], 'Slide title');
}

export function insertTextImageTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '## Slide title',
    '',
    'Describe the key idea that the image supports.',
    '',
    '![Describe what the image shows](https://example.com/image.jpg)',
  ], 'Slide title');
}

export function insertComparisonTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '| Option | Strength | Trade-off |',
    '| --- | --- | --- |',
    '| First option | What it improves | What to watch |',
    '| Second option | What it improves | What to watch |',
  ], 'Option');
}

export function insertQuoteTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '> A short quotation that supports your message.',
    '',
    '— Attribution',
  ], 'A short quotation');
}

export function insertCalloutTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '> **Key point:** Put the most important idea here.',
  ], 'Key point');
}

export function insertChartTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '## Chart or diagram title',
    '',
    '```mermaid',
    'flowchart LR',
    '  accTitle: Two-step process',
    '  accDescr: The first step leads to the second.',
    '  A[First step] --> B[Second step]',
    '```',
  ], 'Chart or diagram title');
}

export function insertCodeExampleTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '## Code example',
    '',
    '```js',
    'const answer = 42;',
    'console.log(answer);',
    '```',
  ], 'Code example');
}

export function insertMathExampleTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '## Math example',
    '',
    'Inline: $e^{i\\pi} + 1 = 0$.',
    '',
    '$$',
    'a^2 + b^2 = c^2',
    '$$',
  ], 'Math example');
}

export function insertReferencesTemplate(markdown: string, start: number, end: number): InsertionResult {
  return insertMarkdownTemplate(markdown, start, end, [
    '## References',
    '',
    '- [Reference title](https://example.com/reference)',
  ], 'References');
}

/** Editable native-Markdown templates used by the Templates menu. */
export const MARKDOWN_TEMPLATES = [
  { id: 'section', label: 'Section heading', hint: 'Lead-in slide with a section heading', insertion: insertSectionTemplate },
  { id: 'content', label: 'Standard content', hint: 'Heading, summary and two bullets', insertion: insertContentTemplate },
  { id: 'text-image', label: 'Text + image', hint: 'Heading, text and an image with alt placeholder', insertion: insertTextImageTemplate },
  { id: 'columns', label: 'Two-column layout', hint: 'Simple two-column comparison table', insertion: insertLayoutTemplate },
  { id: 'comparison', label: 'Comparison table', hint: 'Three-column option comparison table', insertion: insertComparisonTemplate },
  { id: 'quote', label: 'Quote', hint: 'Blockquote with attribution', insertion: insertQuoteTemplate },
  { id: 'callout', label: 'Callout', hint: 'Blockquote with a bold key point', insertion: insertCalloutTemplate },
  { id: 'chart', label: 'Chart or diagram', hint: 'Mermaid flowchart with accessible title and description', insertion: insertChartTemplate },
  { id: 'code', label: 'Code example', hint: 'Fenced JavaScript code block', insertion: insertCodeExampleTemplate },
  { id: 'math', label: 'Math example', hint: 'Inline and display math', insertion: insertMathExampleTemplate },
  { id: 'references', label: 'References', hint: 'Linked reference list', insertion: insertReferencesTemplate },
] as const;

export function buildTitleSlideMarkdown(metadata: DeckMetadata, fallbackTitle = ''): string {
  const title = metadata.title?.trim() || fallbackTitle.trim() || 'Untitled presentation';
  const lines = ['<!-- _class: lead -->', '', `# ${title}`];
  if (metadata.subtitle?.trim()) lines.push('', `## ${metadata.subtitle.trim()}`);
  const dateLocation = [metadata.date?.trim(), metadata.location?.trim()].filter(Boolean).join(' · ');
  if (dateLocation) lines.push('', dateLocation);
  if (metadata.speakers?.trim()) {
    const speakers = metadata.speakers.split(';').map(name => name.trim()).filter(Boolean).join(' · ');
    if (speakers) lines.push('', speakers);
  }
  return lines.join('\n');
}

export function buildClosingSlideMarkdown(metadata: DeckMetadata): string {
  const lines = ['<!-- _class: lead -->', '', `# ${metadata.closingTitle?.trim() || 'Questions?'}`, ''];
  const details = [metadata.closingPrompt?.trim()].filter(Boolean) as string[];
  if (metadata.contactEmail?.trim()) details.push(`[${metadata.contactEmail.trim()}](mailto:${metadata.contactEmail.trim()})`);
  if (metadata.contactUrl?.trim()) details.push(`[${metadata.contactUrl.trim()}](${metadata.contactUrl.trim()})`);
  if (metadata.presentationUrl?.trim()) details.push(`[Slides](${metadata.presentationUrl.trim()})`);
  if (metadata.socialLinks?.trim()) details.push(metadata.socialLinks.trim());
  if (details.length) lines.push(...details.flatMap((detail, index) => index === 0 ? [detail] : ['', detail]));
  return lines.join('\n').trimEnd();
}

function contentStart(markdown: string): number {
  return findFrontMatter(markdown)?.end ?? 0;
}

export function insertTitleSlide(
  markdown: string,
  metadata: DeckMetadata,
  fallbackTitle = '',
): InsertionResult {
  const start = contentStart(markdown);
  const before = markdown.slice(0, start);
  const afterRaw = markdown.slice(start);
  const after = afterRaw.replace(/^\n+/, '');
  const block = buildTitleSlideMarkdown(metadata, fallbackTitle);
  const separator = after.trim().length > 0 ? '\n\n---\n\n' : '\n';
  const prefix = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
  const inserted = `${prefix}${block}${separator}`;
  return {
    markdown: `${before}${inserted}${after}`,
    selectionStart: before.length + prefix.length,
    selectionEnd: before.length + prefix.length + block.length,
  };
}

export function insertClosingSlide(
  markdown: string,
  metadata: DeckMetadata,
): InsertionResult {
  const block = buildClosingSlideMarkdown(metadata);
  const trimmedEnd = markdown.replace(/\s+$/, '');
  const separator = trimmedEnd.length > 0 ? '\n\n---\n\n' : '';
  const insertionStart = trimmedEnd.length;
  return {
    markdown: `${trimmedEnd}${separator}${block}\n`,
    selectionStart: insertionStart + separator.length,
    selectionEnd: insertionStart + separator.length + block.length,
  };
}
