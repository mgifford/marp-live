/**
 * Render Markdown to HTML slides using a non-blocking strategy
 * Uses requestIdleCallback to prevent main thread blocking
 */

import { buildDeckOutline } from './deck';
import type { DeckOutline, DeckToken } from './deck';
import { parseDeckMetadataFromSource } from './metadata';
import { reviewDeck } from './review';
import { DEFAULT_PRESENTATION_APPEARANCE } from './presentation-appearance';
import type { PresentationAppearance } from './presentation-appearance';
import type { ReviewReport } from './review';
import { projectAudienceMarkdown } from './export-source';
import { documentLanguage, wrapInHtmlDocument } from './presentation-html';
import { renderNativeMarp } from './marp-native';

export { getMarpThemeCatalog } from './marp-native';
export type { MarpThemeSummary, NativeMarpRender } from './marp-native';

/**
 * Enhance only actual Mermaid code fences after Marp has parsed Markdown.
 * The generated SVG is loaded as an image, not as executable inline markup.
 */
async function renderMermaidDiagrams(fragment: DocumentFragment): Promise<void> {
  const blocks = fragment.querySelectorAll('pre > code.language-mermaid');
  if (!blocks.length) return;

  try {
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'default',
      flowchart: { htmlLabels: false },
    });
    for (const block of blocks) {
      const code = block.textContent ?? '';
      try {
        const id = 'mermaid-' + Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
        const { svg } = await mermaid.render(id, code);
        const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
        if (parsed.documentElement.localName !== 'svg') continue;
        const title = parsed.querySelector('title')?.textContent?.trim();
        const description = parsed.querySelector('desc')?.textContent?.trim();
        const image = document.createElement('img');
        image.className = 'mermaid-diagram';
        image.alt = [title, description].filter(Boolean).join('. ') || 'Mermaid diagram: ' + code.trim();
        image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
        block.parentElement?.replaceWith(image);
      } catch (error) {
        // Preserve the editable source as a code block if a diagram cannot render.
        console.warn('Mermaid rendering error:', error);
      }
    }
  } catch (error) {
    console.warn('Failed to load Mermaid:', error);
  }
}

/** Extract Marp's already-parsed frontmatter CSS without treating it as HTML. */
function extractCustomStyles(fragment: DocumentFragment): string {
    const uniqueStyles = fragment.querySelector('section[data-style]')?.getAttribute('data-style')?.trim() ?? '';
    if (!uniqueStyles) return '';

    // Scope selectors to match Marp's specificity: div.marpit>svg>foreignObject>section
    const scopedStyles = uniqueStyles.replace(
        /([^{}@][^{}]*)\{([^{}]*)\}/g,
        (fullMatch, selector, properties) => {
            const trimmedSelector = selector.trim();
            // Skip @rules, empty selectors, or already scoped
            if (!trimmedSelector || trimmedSelector.startsWith('@') || trimmedSelector.includes('marpit')) {
                return fullMatch;
            }
            
            // Handle multiple selectors (comma-separated)
            const scopedSelectors = trimmedSelector.split(',').map((s: string) => {
                const sel = s.trim();
                if (sel === 'section') {
                    return `div.marpit>svg>foreignObject>section`;
                }
                return `div.marpit>svg>foreignObject>section ${sel}`;
            }).join(', ');
            
            return `${scopedSelectors} {${properties}}`;
        }
    );
    
    return `/* Custom styles from markdown frontmatter */\n${scopedStyles}`;
}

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
function labelMathJax(templateContent: DocumentFragment, slideTokens: DeckToken[][]): void {
  const images = templateContent.querySelectorAll<SVGSVGElement>('.MathJax svg[role="img"]');
  if (!images.length) return;
  const sources = collectMathSources(slideTokens);
  images.forEach((image, index) => {
    const source = sources[index] || 'mathematical expression';
    image.setAttribute('aria-label', `Math: ${source}`);
  });
}

export interface RenderDeckOptions {
  /** Run editorial review. Only the editor Preview needs it. */
  review?: boolean;
  /** Render optional Mermaid images. Projection/notes-only calls may skip it. */
  enhanceMermaid?: boolean;
}

export interface RenderedDeck {
  html: string;
  /** Markdown with speaker-only comments removed; use for audience-only exports. */
  audienceMarkdown: string;
  deck: DeckOutline;
  review: ReviewReport | null;
  reviewError: string;
}

/**
 * Render slides and their Marp-derived outline during idle time.
 */
export function renderDeck(
  markdown: string,
  theme: 'light' | 'dark' = 'light',
  presentationAppearance: PresentationAppearance = DEFAULT_PRESENTATION_APPEARANCE,
  audienceMode = false,
  options: RenderDeckOptions = {},
): Promise<RenderedDeck> {
  return new Promise((resolve, reject) => {
    const render = async (): Promise<void> => {
      try {
        // Keep emoji as text: Marp's default Twemoji mode fetches SVGs from a CDN.
        // The editor must not require third-party requests to render a deck.
        const result = await renderNativeMarp(markdown);
        const slideTokens = result.slideTokens;
        const metadata = parseDeckMetadataFromSource(markdown);
        const deck = buildDeckOutline(
          slideTokens,
          result.comments,
          markdown.split(/\r\n|\r|\n/).length,
          metadata,
        );
        let review: ReviewReport | null = null;
        let reviewError = '';
        if (options.review !== false) {
          try {
            review = reviewDeck(markdown, slideTokens, deck);
          } catch (error) {
            console.warn('Review analysis failed for this render:', error);
            reviewError = 'The review could not analyse this render. Preview and editing still work.';
          }
        }
        const template = document.createElement('template');
        template.innerHTML = result.html;
        labelMathJax(template.content, slideTokens);
        const customStyles = extractCustomStyles(template.content);
        if (options.enhanceMermaid !== false) await renderMermaidDiagrams(template.content);
        resolve({
          html: wrapInHtmlDocument(template.innerHTML, result.css + '\n' + customStyles, theme, documentLanguage(metadata.lang), presentationAppearance, audienceMode),
          audienceMarkdown: projectAudienceMarkdown(markdown, slideTokens.flat()),
          deck,
          review,
          reviewError,
        });
      } catch (error) {
        reject(error);
      }
    };

    if (typeof requestIdleCallback === 'undefined') void render();
    else requestIdleCallback(() => void render(), { timeout: 1000 });
  });
}

/** Render slides as a standalone HTML document. */
export async function renderMarp(
  markdown: string,
  theme: 'light' | 'dark' = 'light'
): Promise<string> {
  return (await renderDeck(markdown, theme, undefined, false, { review: false })).html;
}

/**
 * Render a standalone audience HTML document from a public projection that
 * never contains speaker notes, resources or scripts in its source or payload.
 */
export async function renderAudienceMarp(
  markdown: string,
  theme: 'light' | 'dark' = 'light'
): Promise<string> {
  const projected = (await renderDeck(markdown, theme, undefined, false, {
    review: false, enhanceMermaid: false,
  })).audienceMarkdown;
  return (await renderDeck(projected, theme, undefined, false, { review: false })).html;
}
