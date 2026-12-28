import { describe, expect, it } from 'vitest';
import legacyDeck from '../../../tests/fixtures/legacy-deck.md?raw';
import legacyUnsupported from '../../../tests/fixtures/legacy-unsupported.md?raw';
import nativeMarp from '../../../tests/fixtures/native-marp.md?raw';
import { LegacyMigrationError, diffMigrationLines, migrateLegacyDeck } from '../legacy-migration';
import { renderDeck } from '../marp';

const fixtures: Record<string, string> = {
  'legacy-deck.md': legacyDeck,
  'legacy-unsupported.md': legacyUnsupported,
  'native-marp.md': nativeMarp,
};

const fixture = (name: string): string => fixtures[name];

describe('legacy deck migration', () => {
  it('returns native Marp-authored input exactly unchanged, even with legacy-looking fenced text', () => {
    const source = fixture('native-marp.md');
    const result = migrateLegacyDeck(source);
    expect(result.changed).toBe(false);
    expect(result.markdown).toBe(source);
    expect(result.warnings).toEqual([]);
    expect(result.stats).toEqual({ directives: 0, supportSections: 0, revealMarkers: 0, generatedSlides: 0 });
  });

  it('converts the legacy fixture to valid Marp Markdown with explicit generated slides and support', async () => {
    const source = fixture('legacy-deck.md');
    const result = migrateLegacyDeck(source);
    expect(result.changed).toBe(true);
    expect(source).toContain('titleSlide: true');
    expect(result.markdown).not.toMatch(/^::[a-z]/im);
    expect(result.markdown).not.toContain('Note:\nThese are speaker notes');
    expect(result.markdown).toContain('<!-- notes:\nThese are speaker notes.');
    expect(result.markdown).toContain('<!-- resources:\n- [Reference article](https://example.com/article)');
    expect(result.markdown).toContain('<!-- script:\nA fuller delivery script.');
    expect(result.markdown).toContain('<!-- _class: lead -->');
    expect(result.markdown).toContain('# Legacy migration fixture');
    expect(result.markdown).toContain('## From the old editor');
    expect(result.markdown).toContain('# Let\'s keep talking');
    expect(result.markdown).toContain('Questions and follow-up');
    expect(result.markdown.indexOf('# Legacy migration fixture')).toBeLessThan(result.markdown.indexOf('# Opening'));
    expect(result.markdown.indexOf('# Layout examples')).toBeLessThan(result.markdown.indexOf('# Let\'s keep talking'));
    expect(result.markdown).toContain('> "Accessibility is a quality issue."');
    expect(result.markdown).toContain('> Important takeaway.');
    expect(result.markdown).toContain('```mermaid\nflowchart LR\n  A --> B\n```');
    expect(result.markdown).toContain('```javascript\nconst answer = 42;\n```');
    expect(result.markdown).toContain('Centered content');
    expect(result.markdown).toContain('![A useful diagram](diagram.png)');
    expect(result.markdown).toContain('Supporting text beside the diagram.');
    expect(result.markdown).toContain('Unknown content stays visible.');
    expect(result.markdown).not.toContain('[>>]');
    expect(result.markdown).not.toContain('{>>}');
    expect(result.markdown).not.toContain('titleSlide:');
    expect(result.markdown).not.toContain('closingSlide:');
    expect(result.markdown).not.toContain('publishedUrl:');
    expect(result.markdown).toContain('unknownField: keep-me');
    expect(result.stats.generatedSlides).toBe(2);
    expect(result.stats.supportSections).toBe(3);
    expect(result.stats.revealMarkers).toBe(4);
    expect(result.stats.directives).toBe(9);

    expect(result.warnings.some(warning => warning.kind === 'lossy' && warning.message.includes('::media-left'))).toBe(true);
    expect(result.warnings.some(warning => warning.kind === 'lossy' && warning.message.includes('::center'))).toBe(true);
    expect(result.warnings.some(warning => warning.kind === 'unsupported' && warning.message.includes('::unknown-widget'))).toBe(true);
    expect(result.warnings.some(warning => warning.kind === 'converted' && warning.message.includes('title slide'))).toBe(true);

    const rendered = await renderDeck(result.markdown);
    expect(rendered.deck.title).toBe('Legacy migration fixture');
    expect(rendered.deck.metadata.lang).toBe('en');
    const firstContent = rendered.deck.slides.find(slide => slide.title === 'Opening');
    expect(firstContent?.notes.join(' ')).toContain('These are speaker notes.');
    expect(firstContent?.resources.join(' ')).toContain('Reference article');
    expect(firstContent?.script.join(' ')).toContain('A fuller delivery script.');
  });

  it('flags unsupported/lossy legacy features without dropping their readable content', () => {
    const source = fixture('legacy-unsupported.md');
    const result = migrateLegacyDeck(source);
    expect(result.changed).toBe(true);
    expect(result.markdown).not.toContain('::iframe');
    expect(result.markdown).not.toContain('::slide-bg');
    expect(result.markdown).not.toContain('::svg');
    expect(result.markdown).not.toContain('::split-right');
    expect(result.markdown).toContain('[Open the linked page](https://example.com/demo)');
    expect(result.markdown).toContain('The chart shows growth.');
    expect(result.markdown).toContain('Chart alt');
    expect(result.markdown).toContain('chart.png');
    expect(result.markdown).not.toContain('themeStylesheet:');
    expect(result.markdown).not.toContain('slideWidth:');
    expect(result.markdown).not.toContain('titleSlideQr:');
    expect(result.markdown).not.toContain('captionsProvider:');
    expect(result.markdown).not.toContain('Language:');
    expect(result.markdown).toContain('lang: fr-CA');
    expect(result.markdown).toContain('colorAccent');
    const messages = result.warnings.map(warning => warning.message).join('\n');
    expect(messages).toContain('::iframe');
    expect(messages).toContain('not enabled');
    expect(messages).toContain('::slide-bg');
    expect(messages).toContain('themeStylesheet');
    expect(messages).toContain('slideWidth/slideHeight');
    expect(messages).toContain('title-slide QR');
    expect(messages).toContain('captionsProvider');
    expect(messages).toContain('color override');
    expect(messages).toContain('side-by-side');
    expect(result.warnings.some(warning => warning.kind === 'unsupported')).toBe(true);
    expect(result.warnings.some(warning => warning.kind === 'lossy')).toBe(true);
  });

  it('maps Language names and respects generated-slide positions', async () => {
    const source = [
      '---',
      'title: Positioned',
      'Language: French',
      'titleSlide: true',
      'closingSlide: true',
      'titleSlideNumber: 1',
      'closingSlideNumber: -1',
      '---',
      '# One',
      '',
      '---',
      '# Two',
    ].join('\n');
    const result = migrateLegacyDeck(source);
    expect(result.markdown).toContain('lang: fr');
    const parsed = await renderDeck(result.markdown);
    expect(parsed.deck.slides.map(slide => slide.title)).toEqual(['Positioned', 'One', 'Questions?', 'Two']);
    // A closing slide inserted at -1 lands at result.length - 1, before the final content slide.
    expect(result.markdown.indexOf('# Questions?')).toBeGreaterThan(result.markdown.indexOf('# One'));
  });

  it('preserves CRLF and BOM when a conversion is needed', () => {
    const source = '\uFEFF# Slide\r\n\r\nNote:\r\nKeep this note.\r\n';
    const result = migrateLegacyDeck(source);
    expect(result.changed).toBe(true);
    expect(result.markdown.startsWith('\uFEFF')).toBe(true);
    expect(result.markdown).toContain('\r\n');
    expect(result.markdown).not.toContain('\nNote:');
    expect(result.markdown).toContain('<!-- notes:');
    expect(result.markdown).toContain('Keep this note.');
  });

  it('produces a readable add/remove line diff for the preview', () => {
    expect(diffMigrationLines('same\nold\nlast', 'same\nnew\nlast')).toEqual([
      { kind: 'same', text: 'same' },
      { kind: 'removed', text: 'old' },
      { kind: 'added', text: 'new' },
      { kind: 'same', text: 'last' },
    ]);
    expect(diffMigrationLines('a\r\nb', 'a\r\nb')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'same', text: 'b' },
    ]);
  });

  it('rejects malformed legacy front matter and does not leak source changes', () => {
    expect(() => migrateLegacyDeck('---\ntitle: [broken\n---\nNote:\nHello\n')).toThrow(LegacyMigrationError);
    const original = 'Just a paragraph with no legacy syntax.';
    expect(migrateLegacyDeck(original)).toMatchObject({ markdown: original, changed: false, warnings: [] });
  });
});
