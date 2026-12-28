import { describe, expect, it } from 'vitest';
import { getSlideIndexForLine, getSlideJumpLine } from '../deck';
import { renderDeck } from '../marp';

describe('Marp-derived deck outline', () => {
  it('maps slides and headings to Marp source lines', async () => {
    const markdown = [
      '---',
      'marp: true',
      'paginate: true',
      '---',
      '# Welcome',
      '',
      'Opening slide.',
      '',
      '---',
      '',
      '## Second heading',
      '',
      '### Detail',
      '',
      '- A point',
      '',
      '---',
      '',
      '# Closing',
    ].join('\n');
    const lines = markdown.split('\n');
    const { deck } = await renderDeck(markdown);

    expect(deck.title).toBe('Welcome');
    expect(deck.slides).toHaveLength(3);
    expect(deck.slides[0].headings).toEqual([
      { level: 1, text: 'Welcome', line: lines.indexOf('# Welcome') },
    ]);
    expect(deck.slides[1].headings.map(heading => heading.text)).toEqual(['Second heading', 'Detail']);
    expect(deck.slides[1].headings.map(heading => heading.level)).toEqual([2, 3]);
    expect(deck.slides[1].headings[0].line).toBe(lines.indexOf('## Second heading'));
    expect(deck.slides[1].contentLine).toBe(lines.indexOf('## Second heading'));
    expect(deck.slides[1].title).toBe('Second heading');
    expect(getSlideJumpLine(deck.slides[1])).toBe(lines.indexOf('## Second heading'));
    // The separator line belongs to the slide that starts after it.
    const secondHeadingLine = lines.indexOf('## Second heading');
    const secondSeparatorLine = lines.slice(0, secondHeadingLine).lastIndexOf('---');
    expect(getSlideIndexForLine(deck, secondSeparatorLine)).toBe(1);
    expect(getSlideIndexForLine(deck, lines.indexOf('### Detail'))).toBe(1);
    expect(getSlideIndexForLine(deck, lines.indexOf('# Closing'))).toBe(2);
  });

  it('does not split on fenced separators or headings inside code', async () => {
    const markdown = [
      '# One',
      '',
      '```md',
      '---',
      '# Not a heading',
      '---',
      '```',
      '',
      '---',
      '',
      '# Two',
    ].join('\n');
    const { deck } = await renderDeck(markdown);

    expect(deck.slides).toHaveLength(2);
    expect(deck.slides[0].headings.map(heading => heading.text)).toEqual(['One']);
    expect(deck.slides[1].headings.map(heading => heading.text)).toEqual(['Two']);
  });

  it('falls back for untitled slides and extracts real speaker notes only', async () => {
    const markdown = [
      '# First',
      '',
      '<!-- _class: invert -->',
      '',
      '<!-- Real note -->',
      '',
      '<!--',
      'Second note line',
      '-->',
      '',
      '---',
      '',
      'Just content without a heading',
      '',
      '---',
      '',
      '# Third',
    ].join('\n');
    const lines = markdown.split('\n');
    const { deck } = await renderDeck(markdown);

    expect(deck.slides[0].notes).toEqual(['Real note', 'Second note line']);
    expect(deck.slides[1].title).toBe('');
    expect(deck.slides[1].headings).toEqual([]);
    expect(deck.slides[1].contentLine).toBe(lines.indexOf('Just content without a heading'));
    expect(getSlideJumpLine(deck.slides[1])).toBe(lines.indexOf('Just content without a heading'));
    expect(deck.slides[2].title).toBe('Third');
  });

  it('flattens formatted heading text without Markdown syntax', async () => {
    const { deck } = await renderDeck('# Intro **to** `Marp` [today](https://example.com)');
    expect(deck.slides[0].title).toBe('Intro to Marp today');
  });
});

describe('structured support comments and metadata', () => {
  it('separates speaker notes, resources and script while retaining unlabelled comments as notes', async () => {
    const markdown = [
      '---',
      'title: Metadata title',
      'lang: en-CA',
      'durationMinutes: 20',
      '---',
      '# Slide',
      '',
      '<!-- notes: Start with the key message. -->',
      '',
      '<!-- resources:',
      '- [Reference article](https://example.com/article)',
      '-->',
      '',
      '<!-- script:',
      'A fuller delivery script.',
      '-->',
      '',
      '<!-- ordinary comment stays a note -->',
      '',
      '<!-- _class: invert -->',
    ].join('\n');
    const { deck } = await renderDeck(markdown);
    expect(deck.metadata).toMatchObject({ title: 'Metadata title', lang: 'en-CA', durationMinutes: 20 });
    expect(deck.title).toBe('Metadata title');
    expect(deck.slides[0].notes).toEqual(['Start with the key message.', 'ordinary comment stays a note']);
    expect(deck.slides[0].resources).toEqual(['- [Reference article](https://example.com/article)']);
    expect(deck.slides[0].script).toEqual(['A fuller delivery script.']);
    // A Marp directive comment must not become a note.
    expect(deck.slides[0].notes.join(' ')).not.toContain('_class');
  });

  it('uses the first heading as title when metadata has no title', async () => {
    const { deck } = await renderDeck('---\nlang: fr\n---\n# Heading title');
    expect(deck.title).toBe('Heading title');
    expect(deck.metadata.lang).toBe('fr');
  });

  it('applies a valid deck lang to the preview/export document and falls back for invalid tags', async () => {
    const valid = await renderDeck('---\nlang: fr-ca\n---\n# Bonjour');
    expect(valid.html).toContain('<html lang="fr-CA">');
    const invalid = await renderDeck('---\nlang: not a tag\n---\n# Hello');
    expect(invalid.html).toContain('<html lang="en">');
  });
});
