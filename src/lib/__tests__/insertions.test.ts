import { describe, expect, it } from 'vitest';
import {
  applyBulletList,
  applyHeading,
  buildClosingSlideMarkdown,
  buildTitleSlideMarkdown,
  insertClosingSlide,
  insertCodeBlock,
  insertImage,
  insertInlineMath,
  insertLayoutTemplate,
  insertLink,
  insertMermaidDiagram,
  insertResources,
  insertScript,
  insertSlideBreak,
  insertSpeakerNotes,
  insertTitleSlide,
  MARKDOWN_TEMPLATES,
  wrapBold,
  wrapItalic,
} from '../insertions';

const metadata = {
  title: 'My talk',
  subtitle: 'Accessible by design',
  date: '2026-03-22',
  location: 'Toronto',
  speakers: 'Alice; Bob',
  closingTitle: 'Thanks',
  closingPrompt: 'Keep the conversation going.',
  contactEmail: 'hello@example.com',
  contactUrl: 'https://example.com',
  presentationUrl: 'https://example.com/slides',
  socialLinks: 'Mastodon @example',
  lang: 'en',
  durationMinutes: 20,
};

describe('insertion helpers', () => {
  it('wraps selections and selects the editable placeholder', () => {
    const bold = wrapBold('A text', 2, 6);
    expect(bold.markdown).toBe('A **text**');
    expect(bold.markdown.slice(bold.selectionStart, bold.selectionEnd)).toBe('text');
    const italic = wrapItalic('A text', 2, 6);
    expect(italic.markdown).toBe('A *text*');
    const link = insertLink('See docs', 4, 8);
    expect(link.markdown).toBe('See [docs](https://example.com)');
    expect(link.markdown.slice(link.selectionStart, link.selectionEnd)).toBe('docs');
    const image = insertImage('Caption', 0, 7);
    expect(image.markdown).toContain('![Caption](https://example.com/image.jpg)');
    const math = insertInlineMath('', 0, 0);
    expect(math.markdown).toBe('$E = mc^2$');
  });

  it('turns the current line into a level-two heading and converts list lines', () => {
    expect(applyHeading('Slide title', 0, 0).markdown).toBe('## Slide title');
    expect(applyHeading('### Old', 0, 0).markdown).toBe('## Old');
    expect(applyHeading('', 0, 0).markdown).toBe('## Slide heading');
    expect(applyBulletList('One\nTwo\nThree', 0, 4).markdown).toBe('- One\n- Two\nThree');
    expect(applyBulletList('1. One\n2. Two', 0, '1. One\n2. Two'.length).markdown).toBe('- One\n- Two');
    expect(applyBulletList('', 0, 0).markdown).toBe('- List item');
  });

  it('inserts blocks with valid boundaries and selects their content', () => {
    const before = 'Text before';
    const note = insertSpeakerNotes(before, before.length, before.length);
    expect(note.markdown).toBe('Text before\n\n<!-- notes:\nSpeaker notes go here.\n-->');
    expect(note.markdown.slice(note.selectionStart, note.selectionEnd)).toBe('Speaker notes go here.');
    const resource = insertResources('', 0, 0);
    expect(resource.markdown).toContain('<!-- resources:\n- [Reference title](https://example.com)\n-->');
    const script = insertScript('', 0, 0);
    expect(script.markdown).toContain('<!-- script:\nAdd fuller delivery text here.\n-->');
    const code = insertCodeBlock('', 0, 0);
    expect(code.markdown).toBe('```\ncode\n```');
    expect(code.markdown.slice(code.selectionStart, code.selectionEnd)).toBe('code');
    const mermaid = insertMermaidDiagram('', 0, 0);
    expect(mermaid.markdown).toContain('```mermaid\nflowchart LR\n  accTitle: Start to finish flow\n  accDescr: A start step points to an end step.\n  A[Start] --> B[End]\n```');
    expect(mermaid.markdown.slice(mermaid.selectionStart, mermaid.selectionEnd)).toContain('accTitle: Start to finish flow');
    const layout = insertLayoutTemplate('', 0, 0);
    expect(layout.markdown).toContain('| Left column | Right column |\n| --- | --- |');
    expect(layout.markdown.slice(layout.selectionStart, layout.selectionEnd)).toBe('Left column');
  });

  it('inserts slide breaks at the selection and puts the caret after the break', () => {
    const result = insertSlideBreak('# One\n\nText', '# One\n\nText'.length, '# One\n\nText'.length);
    expect(result.markdown).toBe('# One\n\nText\n---\n');
    expect(result.selectionStart).toBe('# One\n\nText'.length + 5);
    expect(result.selectionStart).toBe(result.selectionEnd);
  });

  it('builds explicit title and closing slides from optional metadata', () => {
    const title = buildTitleSlideMarkdown(metadata);
    expect(title).toContain('<!-- _class: lead -->');
    expect(title).toContain('# My talk');
    expect(title).toContain('## Accessible by design');
    expect(title).toContain('2026-03-22 · Toronto');
    expect(title).toContain('Alice · Bob');
    const closing = buildClosingSlideMarkdown(metadata);
    expect(closing).toContain('# Thanks');
    expect(closing).toContain('Keep the conversation going.');
    expect(closing).toContain('hello@example.com');
    expect(closing).toContain('https://example.com/slides');
    expect(closing).toContain('Mastodon @example');

    const source = '---\nmarp: true\n---\n\n# Existing\n';
    const inserted = insertTitleSlide(source, metadata);
    expect(inserted.markdown.indexOf('# My talk')).toBeGreaterThan(inserted.markdown.indexOf('marp: true'));
    expect(inserted.markdown).toContain('\n---\n\n# Existing');
    const appended = insertClosingSlide(source, metadata);
    expect(appended.markdown).toContain('# Existing');
    expect(appended.markdown).toContain('\n---\n\n<!-- _class: lead -->');
    expect(appended.markdown).toContain('# Thanks');
  });
});

describe('native Markdown templates', () => {
  it('registers the full template range as editable Markdown with selected placeholders', () => {
    expect(MARKDOWN_TEMPLATES.map(template => template.label)).toEqual([
      'Section heading', 'Standard content', 'Text + image', 'Two-column layout',
      'Comparison table', 'Quote', 'Callout', 'Chart or diagram', 'Code example',
      'Math example', 'References',
    ]);
    for (const template of MARKDOWN_TEMPLATES) {
      const result = template.insertion('Body', 4, 4);
      expect(result.markdown.length).toBeGreaterThan(4);
      expect(result.selectionEnd).toBeGreaterThan(result.selectionStart);
      expect(result.markdown).not.toMatch(/^\s*::/m);
      expect(result.markdown.slice(result.selectionStart, result.selectionEnd).length).toBeGreaterThan(0);
    }
    const byId = Object.fromEntries(MARKDOWN_TEMPLATES.map(template => [template.id, template.insertion('', 0, 0).markdown]));
    expect(byId.section).toContain('<!-- _class: lead -->');
    expect(byId['text-image']).toContain('![Describe what the image shows](');
    expect(byId.comparison).toContain('| Option | Strength | Trade-off |');
    expect(byId.quote).toContain('> A short quotation');
    expect(byId.callout).toContain('**Key point:**');
    expect(byId.chart).toContain('accTitle: Two-step process');
    expect(byId.chart).toContain('accDescr: The first step leads to the second.');
    expect(byId.code).toContain('```js');
    expect(byId.math).toContain('$$');
    expect(byId.references).toContain('- [Reference title](https://example.com/reference)');
  });
});
