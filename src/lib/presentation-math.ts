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

/** MathJax SVG output uses an unlabeled role="img"; attach its source as a text alternative. */
export function labelMathJax(templateContent: DocumentFragment, slideTokens: DeckToken[][]): void {
  const images = templateContent.querySelectorAll<SVGSVGElement>('.MathJax svg[role="img"]');
  if (!images.length) return;
  const sources = collectMathSources(slideTokens);
  images.forEach((image, index) => {
    const source = sources[index] || 'mathematical expression';
    image.setAttribute('aria-label', `Math: ${source}`);
  });
}
