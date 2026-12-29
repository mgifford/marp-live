import { describe, expect, it } from 'vitest';
import { renderDeck } from '../marp';
import { reviewDeck } from '../review';
import type { DeckOutline, DeckToken } from '../deck';

async function review(markdown: string) {
  const rendered = await renderDeck(markdown);
  return rendered.review;
}

const VALID = '---\nmarp: true\nlang: en-CA\n---\n# A title\n\n## A clear section\n\n[Read the accessibility guide](https://example.com/guide)\n\n![A labelled chart](https://example.com/chart.png)';

describe('token-derived review findings', () => {
  it('finds nothing in a clean, language-tagged deck with descriptive alt and link text', async () => {
    expect(await review(VALID)).toEqual({ findings: [] });
  });

  it('reports missing image alternatives but honours explicit decorative marks', async () => {
    const missing = await review('---\nmarp: true\nlang: en\n---\n# Image slide\n\n![](https://example.com/a.png)');
    expect(missing?.findings).toEqual([
      expect.objectContaining({ rule: 'image-alt', severity: 'warning', basis: 'detected', slideIndex: 0, line: 6, title: 'Image has no text alternative' }),
    ]);
    const decorative = await review('---\nmarp: true\nlang: en\n---\n# Decorative\n\n![decorative: separator rule](https://example.com/a.png)');
    expect(decorative?.findings).toEqual([]);
  });

  it('labels heading-level skips and generic link text as heuristics with source locations', async () => {
    const result = await review('---\nmarp: true\nlang: en\n---\n# Heading\n\n### Skipped level\n\n[click here](https://example.com/guide)');
    expect(result?.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: 'heading-level', basis: 'heuristic', slideIndex: 0, line: 6, title: expect.stringContaining('H1') }),
      expect.objectContaining({ rule: 'link-text', basis: 'heuristic', slideIndex: 0, line: 8, title: expect.stringContaining('click here') }),
    ]));
  });

  it('reports missing, invalid and non-text document language values', async () => {
    expect((await review('# No front matter'))?.findings).toEqual([
      expect.objectContaining({ rule: 'document-language', severity: 'warning', basis: 'detected' }),
    ]);
    expect((await review('---\nmarp: true\nlang: en_US\n---\n# Bad tag'))?.findings).toEqual([
      expect.objectContaining({ rule: 'document-language', severity: 'error', title: expect.stringContaining('not a BCP 47') }),
    ]);
    expect((await review('---\nmarp: true\nlang: [en, fr]\n---\n# List'))?.findings).toEqual([
      expect.objectContaining({ rule: 'document-language', severity: 'error', title: expect.stringContaining('not a valid text tag') }),
    ]);
  });

  it('reports malformed front matter without crashing the render or review', async () => {
    const rendered = await renderDeck('---\ntitle: [broken\n---\n# Deck');
    expect(rendered.review?.findings).toEqual([
      expect.objectContaining({ rule: 'front-matter', severity: 'error', basis: 'detected', slideIndex: null }),
    ]);
    expect(rendered.reviewError).toBe('');
    expect(rendered.html).toContain('<!DOCTYPE html>');
  });

  it('does not treat literal raw HTML text as rendered Markdown images or links', async () => {
    const result = await review('---\nmarp: true\nlang: en\n---\n# Raw\n\n<img src="x.png" alt="">\n\n<a href="https://example.com">click here</a>');
    expect(result?.findings).toEqual([]);
  });

  it('falls back to the slide source start when a token has no source map', () => {
    const deck: DeckOutline = {
      title: 'No map', metadata: { lang: 'en' }, slides: [{
        index: 0, startLine: 8, endLine: 9, contentLine: 8, title: '', headings: [], notes: [], resources: [], script: [],
      }],
    };
    const token: DeckToken = { type: 'inline', map: null, children: [{ type: 'image', attrs: [['src', 'a.png'], ['alt', '']] }] };
    const result = reviewDeck('', [[token]], deck);
    expect(result.findings.find(finding => finding.rule === 'image-alt')).toEqual(expect.objectContaining({ slideIndex: 0, line: 8 }));
  });
});
