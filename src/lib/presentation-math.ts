import type { DeckToken } from './deck';

function collectMathSources(tokens: DeckToken[][]): string[] {
  const sources: string[] = [];
  const visit = (tokenList: DeckToken[]): void => {
    for (const token of tokenList) {
      if (token.type === 'marp_math_inline' || token.type === 'marp_math_block') {
        sources.push((token.content ?? '').replace(/\s+/g, ' ').trim());
      }
      if (token.children?.length) visit(token.children);
    }
  };
  for (const slideTokens of tokens) visit(slideTokens);
  return sources;
}

/**
 * Label one MathJax container per authored math expression. MathJax v4 can
 * split an inline expression across several SVG fragments, so labeling SVG
 * images by document order would mis-associate sources and leave fragments
 * unnamed. Hide the internal fragments from assistive technology and expose
 * the container as the single named image instead.
 */
export function labelMathJax(templateContent: DocumentFragment, slideTokens: DeckToken[][]): void {
  const containers = templateContent.querySelectorAll<HTMLElement>('.MathJax');
  if (!containers.length) return;
  const sources = collectMathSources(slideTokens);
  containers.forEach((container, index) => {
    const source = sources[index] || 'mathematical expression';
    container.setAttribute('role', 'img');
    container.setAttribute('aria-label', `Math: ${source}`);
    for (const image of container.querySelectorAll('svg[role="img"]')) {
      image.setAttribute('aria-hidden', 'true');
      image.setAttribute('focusable', 'false');
    }
  });
}
