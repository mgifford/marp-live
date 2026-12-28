/**
 * Render Markdown to HTML slides using a non-blocking strategy
 * Uses requestIdleCallback to prevent main thread blocking
 */

import { buildDeckOutline } from './deck';
import type { DeckOutline, DeckToken } from './deck';
import { parseDeckMetadataFromSource } from './metadata';

type MarpCore = typeof import('@marp-team/marp-core').default;

let marpClass: MarpCore | null = null;

async function getMarpClass(): Promise<MarpCore> {
  if (marpClass) return marpClass;
  try {
    const marpModule = await import('@marp-team/marp-core');
    marpClass = (marpModule.Marp || marpModule.default || marpModule) as MarpCore;
    return marpClass;
  } catch (error) {
    console.error('Failed to load Marp Core:', error);
    throw new Error('Failed to load Marp Core', { cause: error });
  }
}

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

function documentLanguage(lang: string | undefined): string {
  const candidate = lang?.trim();
  if (!candidate) return 'en';
  try {
    return Intl.getCanonicalLocales(candidate)[0] ?? 'en';
  } catch {
    return 'en';
  }
}

function wrapInHtmlDocument(
  htmlContent: string,
  cssContent: string,
  theme: 'light' | 'dark',
  language = 'en',
): string {
    const bgColor = theme === 'dark' ? '#1e1e1e' : '#e0e0e0';
    const textColor = theme === 'dark' ? '#e0e0e0' : '#333';
    // Author CSS must stay in the style element even if it contains HTML-like text.
    const safeCss = cssContent.replace(/<\/style/gi, match => '\\3c ' + match.slice(1));
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');

    return `<!DOCTYPE html>
<html lang="${language}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src https: data: blob:; font-src https: data:; base-uri 'none'; form-action 'none'; object-src 'none'">
  <title>Marp Slides</title>
  <style>
    ${safeCss}
    /* Basic styles for preview */
    body { background-color: var(--preview-background, ${bgColor}); color: var(--preview-text, ${textColor}); margin: 0; padding: 2rem; }
    .mermaid-diagram { display: block; max-width: 100%; max-height: 100%; margin-inline: auto; }
    
/* Enhance the visual of slides in the preview window */
    .marpit { display: flex; flex-direction: column; align-items: center; gap: 2rem; }
    .marpit > svg { box-shadow: 0 10px 30px rgba(0,0,0,0.2); border-radius: 8px; width: 100%; max-width: 1000px; height: auto; background-color: #fff; }
    body.preview-mode { padding: 1rem; }
    body.preview-mode .marpit { gap: 0; }
    body.preview-mode .marpit > svg:not(.active) { display: none; }

    /* Keep presentation controls outside the fixed-aspect slide canvas. */
    #deck-start, #deck-controls button {
      font: inherit; min-height: 2.75rem; padding: 0.4rem 0.75rem;
      background: ButtonFace; color: ButtonText; border: 1px solid ButtonText;
      border-radius: 0.25rem; cursor: pointer;
    }
    #deck-start { margin-bottom: 1rem; }
    #deck-start, #deck-controls { color-scheme: ${theme}; }
    #deck-controls button[aria-disabled="true"] { color: GrayText; cursor: default; }
    #deck-start:focus-visible, #deck-controls button:focus-visible { outline: 3px solid Highlight; outline-offset: 3px; }
    #deck-controls { background: Canvas; color: CanvasText; padding: 0.5rem; border-top: 1px solid CanvasText; }
    #deck-controls:not([hidden]) { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 0.75rem; }
    #deck-position { min-width: 6rem; text-align: center; }
    #deck-content:focus-visible { outline: 3px solid Highlight; outline-offset: -3px; }

    body.presentation-mode { display: flex; flex-direction: column; height: 100vh; padding: 0; background-color: #000; overflow: auto; }
    body.presentation-mode #deck-content { flex: 1; min-height: 0; }
    body.presentation-mode .marpit { display: block; height: 100%; width: 100%; gap: 0; }
    body.presentation-mode .marpit > svg { display: none; width: 100%; height: 100%; max-width: none; border-radius: 0; box-shadow: none; }
    body.presentation-mode .marpit > svg.active { display: block; }
    @media (forced-colors: active) {
      #deck-controls { border-color: CanvasText; }
    }
  </style>
</head>
<body>
  <button id="deck-start" type="button" hidden>Present slides</button>
  <main id="deck-content" aria-label="Slides" tabindex="-1">
    ${htmlContent}
  </main>
  <nav id="deck-controls" aria-label="Presentation controls" hidden>
    <button id="deck-previous" type="button">Previous slide</button>
    <span id="deck-position" role="status" aria-atomic="true"></span>
    <button id="deck-next" type="button">Next slide</button>
    <button id="deck-exit" type="button">Exit presentation</button>
  </nav>
  <script nonce="${nonce}">
    (function() {
      const isEmbedded = window.parent !== window;
      const svgs = Array.from(document.querySelectorAll('.marpit > svg'));
      const deck = document.getElementById('deck-content');
      const start = document.getElementById('deck-start');
      const controls = document.getElementById('deck-controls');
      const previous = document.getElementById('deck-previous');
      const next = document.getElementById('deck-next');
      const position = document.getElementById('deck-position');
      const exit = document.getElementById('deck-exit');
      let currentSlideIndex = 0;
      let isPresentation = false;

      start.hidden = isEmbedded || !svgs.length;
      document.body.classList.toggle('preview-mode', isEmbedded);

      function updateSlides() {
        svgs.forEach((svg, index) => {
          svg.classList.toggle('active', index === currentSlideIndex);
        });
        previous.setAttribute('aria-disabled', String(currentSlideIndex === 0 || !svgs.length));
        next.setAttribute('aria-disabled', String(currentSlideIndex >= svgs.length - 1));
        position.textContent = 'Slide ' + (currentSlideIndex + 1) + ' of ' + svgs.length;
      }

      function goTo(index) {
        const target = Math.max(0, Math.min(index, svgs.length - 1));
        if (target === currentSlideIndex) return;
        // A slide link must not retain focus when its slide is hidden.
        if (svgs[currentSlideIndex].contains(document.activeElement)) deck.focus();
        currentSlideIndex = target;
        updateSlides();
      }

      function enterPresentation() {
        if (!svgs.length || isPresentation) return;
        let minDistance = Infinity;
        svgs.forEach((svg, index) => {
          const rect = svg.getBoundingClientRect();
          // In embedded preview mode only the selected slide is displayed.
          if (!rect.width || !rect.height) return;
          const distance = Math.abs(rect.top);
          if (distance < minDistance) {
            minDistance = distance;
            currentSlideIndex = index;
          }
        });
        isPresentation = true;
        start.hidden = true;
        controls.hidden = false;
        document.body.classList.add('presentation-mode');
        updateSlides();
        deck.focus({ preventScroll: true });
      }

      function leavePresentation() {
        if (!isPresentation) return;
        isPresentation = false;
        document.body.classList.remove('presentation-mode');
        updateSlides();
        start.hidden = isEmbedded;
        controls.hidden = true;
        if (isEmbedded) svgs[currentSlideIndex]?.scrollIntoView({ behavior: 'auto', block: 'center' });
        else start.focus();
      }

      function requestExit() {
        if (isEmbedded) window.parent.postMessage({ type: 'exit-fullscreen-request' }, '*');
        else leavePresentation();
      }

      start.addEventListener('click', enterPresentation);
      previous.addEventListener('click', () => goTo(currentSlideIndex - 1));
      next.addEventListener('click', () => goTo(currentSlideIndex + 1));
      exit.addEventListener('click', requestExit);

      window.addEventListener('message', (e) => {
        if (!isEmbedded || e.source !== window.parent) return;
        if (e.data?.type === 'enter-fullscreen') enterPresentation();
        else if (e.data?.type === 'exit-fullscreen') leavePresentation();
        else if (e.data?.type === 'preview-select-slide') {
          if (!svgs.length) return;
          const requested = Number(e.data.index);
          if (!Number.isFinite(requested)) return;
          currentSlideIndex = Math.max(0, Math.min(svgs.length - 1, Math.trunc(requested)));
          updateSlides();
          if (!isPresentation) window.scrollTo(0, 0);
        }
        else if (e.data?.type === 'preview-theme') {
          if (e.data.theme === 'dark') {
            document.body.style.setProperty('--preview-background', '#1e1e1e');
            document.body.style.setProperty('--preview-text', '#e0e0e0');
            controls.style.colorScheme = 'dark';
          } else if (e.data.theme === 'light') {
            document.body.style.setProperty('--preview-background', '#e0e0e0');
            document.body.style.setProperty('--preview-text', '#333');
            controls.style.colorScheme = 'light';
          }
        }
      });

      document.addEventListener('keydown', (e) => {
        if (!isPresentation || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          requestExit();
          return;
        }
        if (e.target instanceof Element && e.target.closest('a, button, input, textarea, select, [contenteditable]')) return;

        if (['ArrowRight', 'ArrowDown', ' ', 'PageDown'].includes(e.key)) {
          e.preventDefault();
          goTo(currentSlideIndex + 1);
        } else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) {
          e.preventDefault();
          goTo(currentSlideIndex - 1);
        } else if (e.key === 'Home') {
          e.preventDefault();
          goTo(0);
        } else if (e.key === 'End') {
          e.preventDefault();
          goTo(svgs.length - 1);
        }
      });

      deck.addEventListener('click', (e) => {
        if (!isPresentation || e.defaultPrevented || window.getSelection()?.toString()) return;
        if (e.target instanceof Element && e.target.closest('a, button, input, textarea, select, [contenteditable]')) return;
        goTo(currentSlideIndex + (e.clientX < window.innerWidth * 0.2 ? -1 : 1));
      });

      updateSlides();
    })();
  </script>
</body>
</html>`;
}

export interface RenderedDeck {
  html: string;
  deck: DeckOutline;
}

/**
 * Render slides and their Marp-derived outline during idle time.
 */
export function renderDeck(
  markdown: string,
  theme: 'light' | 'dark' = 'light'
): Promise<RenderedDeck> {
  return new Promise((resolve, reject) => {
    const render = async (): Promise<void> => {
      try {
        const Marp = await getMarpClass();
        // Keep emoji as text: Marp's default Twemoji mode fetches SVGs from a CDN.
        // The editor must not require third-party requests to render a deck.
        const marp = new Marp({
          html: false,
          script: false,
          emoji: { shortcode: true, unicode: true },
        });
        const result = marp.render(markdown);
        const slideTokens = (marp as unknown as { lastSlideTokens?: DeckToken[][] }).lastSlideTokens ?? [];
        const metadata = parseDeckMetadataFromSource(markdown);
        const deck = buildDeckOutline(
          slideTokens,
          result.comments,
          markdown.split(/\r\n|\r|\n/).length,
          metadata,
        );
        const template = document.createElement('template');
        template.innerHTML = result.html;
        labelMathJax(template.content, slideTokens);
        const customStyles = extractCustomStyles(template.content);
        await renderMermaidDiagrams(template.content);
        resolve({
          html: wrapInHtmlDocument(template.innerHTML, result.css + '\n' + customStyles, theme, documentLanguage(metadata.lang)),
          deck,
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
  return (await renderDeck(markdown, theme)).html;
}
