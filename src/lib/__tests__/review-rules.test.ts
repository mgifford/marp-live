import { describe, expect, it } from 'vitest';
import { renderDeck } from '../marp';
import { reviewDeck, reviewRepairCandidate } from '../review';
import { reviewRenderedDeck } from '../review-service';
import type { DeckOutline, DeckToken } from '../deck';

async function review(markdown: string) {
  const rendered = await renderDeck(markdown);
  return reviewRenderedDeck({ markdown, deck: rendered.deck, slideTokens: rendered.slideTokens }).review;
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
    const outcome = reviewRenderedDeck({ markdown: '---\ntitle: [broken\n---\n# Deck', deck: rendered.deck, slideTokens: rendered.slideTokens });
    expect(outcome.review?.findings).toEqual([
      expect.objectContaining({ rule: 'front-matter', severity: 'error', basis: 'detected', slideIndex: null }),
    ]);
    expect(outcome.reviewError).toBe('');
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

describe('Phase 3.5 editorial heuristics and repair candidates', () => {
  it('flags generic or filename-like alt text, but accepts a descriptive alternative', async () => {
    const generic = await review('---\nlang: en\n---\n![photo](https://example.com/sunset.png)');
    expect(generic?.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: 'image-alt-quality', basis: 'heuristic', severity: 'warning' }),
    ]));
    const descriptive = await review('---\nlang: en\n---\n![A red bridge at sunset](https://example.com/bridge.png)');
    expect(descriptive?.findings).toEqual([]);
  });

  it('reports missing Mermaid accTitle/accDescr and stays silent when both are present', () => {
    const make = (content: string) => {
      const source = '---\nlang: en\n---\n```mermaid\n' + content + '\n```';
      const deck: DeckOutline = {
        title: 'Diagram', metadata: { lang: 'en' },
        slides: [{ index: 0, startLine: 3, endLine: 8, contentLine: 3, title: '', headings: [], notes: [], resources: [], script: [] }],
      };
      const fence: DeckToken = { type: 'fence', info: 'mermaid', content, map: [3, 7] };
      return reviewDeck(source, [[fence]], deck);
    };
    const missing = make('flowchart LR\n  A --> B');
    expect(missing.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: 'diagram-description', basis: 'detected', title: expect.stringContaining('accTitle') }),
    ]));
    const described = make('flowchart LR\n  accTitle: Two steps\n  accDescr: A leads to B\n  A --> B');
    expect(described.findings.filter(finding => finding.rule === 'diagram-description')).toEqual([]);
  });

  it('flags a notes-only slide as a heuristic without calling notes proof of accessible content', async () => {
    const result = await review('---\nlang: en\n---\n<!-- notes: Only the presenter can read this. -->\n\n---\n\n# Visible slide');
    const notesOnly = result?.findings.filter(finding => finding.rule === 'notes-only');
    expect(notesOnly).toEqual([expect.objectContaining({ slideIndex: 0, basis: 'heuristic', severity: 'warning' })]);
    expect(notesOnly?.[0].why).toContain('may contain essential detail');
  });

  it('offers optional local plain-language tips with a case-preserving replacement', async () => {
    const source = '---\nlang: en\n---\nIn order to finish, utilize this.';
    const result = await review(source);
    const tips = result?.findings.filter(finding => finding.rule === 'plain-language') ?? [];
    expect(tips).toHaveLength(2);
    expect(tips.map(tip => tip.title)).toEqual(['Could “In order to” be simpler?', 'Could “utilize” be simpler?']);
    expect(tips[0].repair).toMatchObject({ kind: 'plain-language', replacement: 'To' });
    expect(tips[0].why).toContain('not an accessibility error');
  });

  it('attaches exact heading, generic-link, image-alt and plain-language repair ranges', async () => {
    const source = '---\nlang: en\n---\n# Heading\n\n### Deeper\n\n[click here](https://example.com/guide)\n\n![](https://example.com/photo.png)\n\nIn order to finish.';
    const result = await review(source);
    const findings = result?.findings ?? [];
    const heading = findings.find(finding => finding.rule === 'heading-level')!;
    expect(heading.repair).toBeDefined();
    expect(source.slice(heading.repair!.start, heading.repair!.end)).toBe('###');
    const candidate = reviewRepairCandidate(source, heading.repair!);
    expect(candidate).not.toBeNull();
    expect(candidate!.split('\n').find(line => line.includes('Deeper'))).toBe('## Deeper');

    const link = findings.find(finding => finding.rule === 'link-text' && finding.repair)!;
    expect(source.slice(link.repair!.start, link.repair!.end)).toBe('click here');
    expect(reviewRepairCandidate(source, link.repair!, 'Read the guide')).toContain('[Read the guide](https://example.com/guide)');

    const image = findings.find(finding => finding.rule === 'image-alt' && finding.repair)!;
    expect(image.repair).toMatchObject({ kind: 'image-alt', editable: true });
    expect(reviewRepairCandidate(source, image.repair!)).toBeNull();
    const withAlt = reviewRepairCandidate(source, image.repair!, 'Sunset over a bridge');
    expect(withAlt).toContain('![Sunset over a bridge](https://example.com/photo.png)');

    const plain = findings.find(finding => finding.rule === 'plain-language')!;
    expect(source.slice(plain.repair!.start, plain.repair!.end)).toBe('In order to');
    expect(reviewRepairCandidate(source, plain.repair!)).toContain('To finish.');
  });

  it('escapes brackets in authored inline replacements rather than breaking Markdown', () => {
    const source = '[click here](https://example.com)';
    const repair = { kind: 'link-text' as const, label: '', description: '', start: 1, end: 11, replacement: '', editable: true };
    expect(reviewRepairCandidate(source, repair, 'Read [the] guide')).toBe('[Read \\[the\\] guide](https://example.com)');
    expect(reviewRepairCandidate(source, repair, '   ')).toBeNull();
    expect(reviewRepairCandidate(source, { ...repair, start: -1 }, 'guide')).toBeNull();
  });
});

describe('deck-wide heading order and first-heading accessibility', () => {
  it('flags a non-H1 first heading and the user-reported H1→H4 jump without treating missing-space hashes as a heading', async () => {
    const source = '---\nmarp: true\nlang: en\n---\nwhat will happen here\n## testing\nfishing fly\n# bigger\n#### jumping\n#####asdfewf';
    const rendered = await renderDeck(source);
    expect(rendered.deck.slides[0].headings.map(heading => heading.level)).toEqual([2, 1, 4]);
    const outcome = reviewRenderedDeck({ markdown: source, deck: rendered.deck, slideTokens: rendered.slideTokens });
    const headingFindings = outcome.review?.findings.filter(finding => finding.rule === 'heading-level') ?? [];
    expect(headingFindings).toHaveLength(2);
    expect(headingFindings[0]).toEqual(expect.objectContaining({
      severity: 'warning', basis: 'heuristic', slideIndex: 0, line: 5,
      title: 'First heading is H2 instead of H1',
      suggestion: expect.stringContaining('Change this heading from H2 to H1'),
    }));
    expect(headingFindings[0].repair).toMatchObject({ kind: 'heading-level', label: 'Change this heading from H2 to H1', replacement: '#' });
    expect(headingFindings[1]).toEqual(expect.objectContaining({
      severity: 'warning', basis: 'heuristic', slideIndex: 0, line: 8,
      title: 'Heading jumps from H1 to H4',
    }));
    expect(headingFindings[1].repair).toMatchObject({ replacement: '##' });
    expect(outcome.review?.findings.some(finding => finding.title.includes('asdfewf') || finding.why.includes('asdfewf'))).toBe(false);
    expect(rendered.html).toContain('<p>#####asdfewf</p>');

    const fixed = source.replace('## testing', '# testing').replace('#### jumping', '## jumping');
    expect((await review(fixed))?.findings.filter(finding => finding.rule === 'heading-level')).toEqual([]);
  });

  it('continues heading order across slides, but allows upward jumps that close subsections', async () => {
    const crossSlide = await review('---\nmarp: true\nlang: en\n---\n# First slide\n\n---\n\n### New slide starts too deep');
    expect(crossSlide?.findings).toEqual([
      expect.objectContaining({ rule: 'heading-level', slideIndex: 1, title: 'Heading jumps from H1 to H3', basis: 'heuristic' }),
    ]);
    const resets = await review('---\nmarp: true\nlang: en\n---\n# Top\n\n## Section\n\n### Detail\n\n#### Deeper\n\n## Next section\n\n# Another top-level section\n\n## Its subsection');
    expect(resets?.findings).toEqual([]);
  });

  it('only checks the first heading in deck order, not a repeated H1 or later H2 sections', async () => {
    const result = await review('---\nmarp: true\nlang: en\n---\n# First\n\n## Subsection\n\n# Next section\n\n## Another subsection');
    expect(result?.findings).toEqual([]);
  });
});
