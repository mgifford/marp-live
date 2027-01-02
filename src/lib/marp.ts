/**
 * Render Markdown to HTML slides using a non-blocking strategy
 * Uses requestIdleCallback to prevent main thread blocking
 */

import { buildDeckOutline } from './deck';
import type { DeckOutline, DeckToken } from './deck';
import { parseDeckMetadataFromSource } from './metadata';
import { DEFAULT_PRESENTATION_APPEARANCE } from './presentation-appearance';
import type { PresentationAppearance } from './presentation-appearance';
import { projectAudienceMarkdown } from './export-source';
import { documentLanguage, wrapInHtmlDocument } from './presentation-html';
import { labelMathJax } from './presentation-math';
import { renderNativeMarp } from './marp-native';

export {
  clearLocalThemes,
  getMarpThemeCatalog,
  listLocalThemes,
  LocalThemeError,
  registerLocalTheme,
  removeLocalTheme,
} from './marp-native';
export type {
  LocalThemeErrorCode,
  LocalThemeRecord,
  MarpThemeSummary,
  NativeMarpRender,
} from './marp-native';
export { MAX_LOCAL_THEME_BYTES } from './theme-css';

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

export interface RenderDeckOptions {
  /** Render optional Mermaid images. Projection/notes-only calls may skip it. */
  enhanceMermaid?: boolean;
  /** Editor-preview-only DOM diagnostics body; public, presenter and export callers omit it. */
  diagnosticsScript?: string;
  /** Imported project assets keyed by normalized relative path, resolved to data URLs for this render only. */
  projectAssets?: ReadonlyMap<string, string>;
}

export interface RenderedDeck {
  html: string;
  /** Markdown with speaker-only comments removed; use for audience-only exports. */
  audienceMarkdown: string;
  deck: DeckOutline;
  /** Typed parser data for the explicit review service; never rendered content. */
  slideTokens: DeckToken[][];
}

function normalizedRenderAssetKey(url: string): string | null {
  let value = url.trim();
  if (!value || value.startsWith('#') || value.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return null;
  value = value.split(/[?#]/, 1)[0];
  try {
    value = decodeURIComponent(value);
  } catch {
    // Keep the literal path for a malformed percent escape.
  }
  value = value.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+/, '').replace(/\/+/g, '/');
  return value ? value.toLowerCase() : null;
}

function resolveRenderedProjectAssets(fragment: DocumentFragment, assets: ReadonlyMap<string, string>): void {
  if (assets.size === 0) return;
  const attributes: [string, string][] = [
    ['img[src]', 'src'], ['source[src]', 'src'], ['video[src]', 'src'], ['video[poster]', 'poster'],
    ['audio[src]', 'src'],
  ];
  for (const [selector, attribute] of attributes) {
    for (const element of Array.from(fragment.querySelectorAll<HTMLElement>(selector))) {
      const value = element.getAttribute(attribute);
      if (!value) continue;
      const key = normalizedRenderAssetKey(value);
      if (!key) continue;
      const resolved = assets.get(key);
      if (resolved) element.setAttribute(attribute, resolved);
    }
  }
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
        const result = await renderNativeMarp(markdown, { projectAssets: options.projectAssets });
        const slideTokens = result.slideTokens;
        const metadata = parseDeckMetadataFromSource(markdown);
        const deck = buildDeckOutline(
          slideTokens,
          result.comments,
          markdown.split(/\r\n|\r|\n/).length,
          metadata,
        );
        const template = document.createElement('template');
        template.innerHTML = result.html;
        if (options.projectAssets) resolveRenderedProjectAssets(template.content, options.projectAssets);
        labelMathJax(template.content, slideTokens);
        const customStyles = extractCustomStyles(template.content);
        if (options.enhanceMermaid !== false && template.content.querySelector('pre > code.language-mermaid')) {
          try {
            const { renderMermaidDiagrams } = await import('./presentation-mermaid');
            await renderMermaidDiagrams(template.content);
          } catch (error) {
            console.warn('Failed to load Mermaid enhancement:', error);
          }
        }
        resolve({
          html: wrapInHtmlDocument(template.innerHTML, result.css + '\n' + customStyles, theme, documentLanguage(metadata.lang), presentationAppearance, audienceMode, { diagnosticsScript: options.diagnosticsScript }),
          audienceMarkdown: projectAudienceMarkdown(markdown, slideTokens.flat()),
          deck,
          slideTokens,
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
  return (await renderDeck(markdown, theme, undefined, false)).html;
}

/**
 * Render a standalone audience HTML document from a public projection that
 * never contains speaker notes, resources or scripts in its source or payload.
 */
export async function renderAudienceMarp(
  markdown: string,
  theme: 'light' | 'dark' = 'light',
  projectAssets?: ReadonlyMap<string, string>,
): Promise<string> {
  const projected = (await renderDeck(markdown, theme, undefined, false, { enhanceMermaid: false })).audienceMarkdown;
  return (await renderDeck(projected, theme, undefined, false, { projectAssets })).html;
}
