import { describe, expect, it, vi } from 'vitest';
import marpSource from '../marp.ts?raw';
import mermaidSource from '../presentation-mermaid.ts?raw';
import mathSource from '../presentation-math.ts?raw';

const { renderMermaidDiagrams } = vi.hoisted(() => ({
  renderMermaidDiagrams: vi.fn(async () => {}),
}));
vi.mock('../presentation-mermaid', () => ({ renderMermaidDiagrams }));

import { renderDeck } from '../marp';

describe('presentation enhancement boundaries', () => {
  it('loads the Mermaid enhancer only for a Mermaid fence when enabled', async () => {
    renderMermaidDiagrams.mockClear();
    const plain = await renderDeck('# Plain');
    expect(renderMermaidDiagrams).not.toHaveBeenCalled();
    expect(plain.html).toContain('Plain');

    const skipped = await renderDeck('# Skipped\n\n```mermaid\ngraph LR\nA-->B\n```', 'light', undefined, false, {
      enhanceMermaid: false,
    });
    expect(renderMermaidDiagrams).not.toHaveBeenCalled();
    expect(skipped.html).toContain('language-mermaid');

    const diagram = await renderDeck('# Diagram\n\n```mermaid\ngraph LR\nA-->B\n```');
    expect(renderMermaidDiagrams).toHaveBeenCalledTimes(1);
    expect(diagram.html).toContain('language-mermaid');
  });

  it('keeps Mermaid and MathJax enhancement code out of render orchestration', () => {
    expect(marpSource).not.toContain("import('mermaid')");
    expect(marpSource).not.toContain('mermaid.initialize');
    expect(marpSource).not.toContain('collectMathSources');
    expect(marpSource).toContain("import('./presentation-mermaid')");
    expect(marpSource).toContain("from './presentation-math'");
    expect(mermaidSource).toContain("await import('mermaid')");
    expect(mermaidSource).toContain("securityLevel: 'strict'");
    expect(mermaidSource).not.toContain('collectMathSources');
    expect(mathSource).toContain('export function labelMathJax(');
    expect(mathSource).toContain('marp_math_inline');
    expect(mathSource).not.toContain('mermaid');
  });
});
