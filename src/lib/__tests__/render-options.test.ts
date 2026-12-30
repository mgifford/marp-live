import { describe, expect, it, vi } from 'vitest';

const { renderMermaid } = vi.hoisted(() => ({ renderMermaid: vi.fn(async () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><title>Flow</title><desc>Start to finish</desc></svg>' })) }));
vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), render: renderMermaid } }));

import { renderDeck } from '../marp';

describe('explicit render work options', () => {
  it('can skip editorial review for audience and export callers', async () => {
    const result = await renderDeck('# No review needed', 'light', undefined, false, { review: false });
    expect(result.review).toBeNull();
    expect(result.reviewError).toBe('');
    expect(result.deck.slides[0]?.title).toBe('No review needed');
    expect(result.audienceMarkdown).toContain('# No review needed');
    expect(result.html).toContain('No review needed');
  });

  it('can skip optional Mermaid enhancement for projection and notes-only work', async () => {
    const before = renderMermaid.mock.calls.length;
    const result = await renderDeck('# Source only\n\n```mermaid\ngraph LR\nA-->B\n```', 'light', undefined, false, {
      review: false,
      enhanceMermaid: false,
    });
    expect(renderMermaid.mock.calls.length).toBe(before);
    expect(result.html).toContain('language-mermaid');
    expect(result.html).toContain('A--&gt;B');
  });
});
