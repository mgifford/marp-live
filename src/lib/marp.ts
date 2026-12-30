/**
 * Render Markdown to HTML slides using a non-blocking strategy
 * Uses requestIdleCallback to prevent main thread blocking
 */

import { buildDeckOutline } from './deck';
import type { DeckOutline, DeckToken } from './deck';
import { parseDeckMetadataFromSource } from './metadata';
import { reviewDeck } from './review';
import { DEFAULT_PRESENTATION_APPEARANCE, PRESENTATION_APPEARANCE_OPTIONS, normalizePresentationAppearance } from './presentation-appearance';
import type { PresentationAppearance } from './presentation-appearance';
import type { ReviewReport } from './review';
import { projectAudienceMarkdown } from './export-source';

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

const PRESENTATION_APPEARANCE_CANVAS_SELECTOR = 'body.presentation-mode:is([data-presentation-appearance="light"], [data-presentation-appearance="light-enhanced"], [data-presentation-appearance="dark"], [data-presentation-appearance="dark-enhanced"])';
const PRESENTATION_APPEARANCE_SELECTOR = `${PRESENTATION_APPEARANCE_CANVAS_SELECTOR} .marpit > svg > foreignObject > section:not([data-marpit-advanced-background])`;

function presentationAppearanceStyles(): string {
  return `
    /* Runtime-only presentation appearance. Source, exports and editor preference are separate. */
    body.presentation-mode:is([data-presentation-appearance="light"], [data-presentation-appearance="light-enhanced"]) {
      --ml-pa-scheme: light; --ml-pa-bg: #ffffff; --ml-pa-fg: #17212b;
      --ml-pa-muted: #374151; --ml-pa-heading: #0b3b6f; --ml-pa-link: #0b4fa8;
      --ml-pa-code: #eef2f6; --ml-pa-cell: #e8eef5; --ml-pa-border: #64748b;
      --ml-pa-focus: #0a4a9e;
    }
    body.presentation-mode:is([data-presentation-appearance="dark"], [data-presentation-appearance="dark-enhanced"]) {
      --ml-pa-scheme: dark; --ml-pa-bg: #0b1220; --ml-pa-fg: #f8fafc;
      --ml-pa-muted: #cbd5e1; --ml-pa-heading: #ffffff; --ml-pa-link: #7dd3fc;
      --ml-pa-code: #1e293b; --ml-pa-cell: #172033; --ml-pa-border: #94a3b8;
      --ml-pa-focus: #9ed4ff;
    }
    /* Enhanced contrast is a level on either base, not a third dark-only theme. */
    body.presentation-mode[data-presentation-appearance="light-enhanced"] {
      --ml-pa-scheme: light; --ml-pa-bg: #ffffff; --ml-pa-fg: #000000;
      --ml-pa-muted: #1f2937; --ml-pa-heading: #000000; --ml-pa-link: #0645ad;
      --ml-pa-code: #f2f2f2; --ml-pa-cell: #ececec; --ml-pa-border: #000000;
      --ml-pa-focus: #003a75;
    }
    body.presentation-mode[data-presentation-appearance="dark-enhanced"] {
      --ml-pa-scheme: dark; --ml-pa-bg: #000000; --ml-pa-fg: #ffffff;
      --ml-pa-muted: #f2f2f2; --ml-pa-heading: #ffffff; --ml-pa-link: #ffff00;
      --ml-pa-code: #111111; --ml-pa-cell: #111111; --ml-pa-border: #ffffff;
      --ml-pa-focus: #00ffff;
    }
    /* The surrounding letterbox canvas follows the chosen palette; authored slide geometry/content is untouched. */
    ${PRESENTATION_APPEARANCE_CANVAS_SELECTOR} {
      background-color: var(--ml-pa-bg) !important;
    }
    ${PRESENTATION_APPEARANCE_CANVAS_SELECTOR} .marpit > svg {
      background-color: var(--ml-pa-bg) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} {
      color-scheme: var(--ml-pa-scheme) !important;
      background-color: var(--ml-pa-bg) !important;
      background-image: none !important;
      color: var(--ml-pa-fg) !important;
      --bgColor-default: var(--ml-pa-bg) !important;
      --fgColor-default: var(--ml-pa-fg) !important;
      --fgColor-muted: var(--ml-pa-muted) !important;
      --fgColor-accent: var(--ml-pa-link) !important;
      --borderColor-default: var(--ml-pa-border) !important;
      --borderColor-muted: var(--ml-pa-border) !important;
      --bgColor-muted: var(--ml-pa-code) !important;
      --bgColor-neutral-muted: var(--ml-pa-code) !important;
      --color-background: var(--ml-pa-bg) !important;
      --color-foreground: var(--ml-pa-fg) !important;
      --color-dimmed: var(--ml-pa-muted) !important;
      --color-highlight: var(--ml-pa-link) !important;
      --color-highlight-heading: var(--ml-pa-heading) !important;
      --color-background-code: var(--ml-pa-code) !important;
      --h1-color: var(--ml-pa-heading) !important;
      --heading-strong-color: var(--ml-pa-heading) !important;
      --header-footer-color: var(--ml-pa-muted) !important;
      --paginate-color: var(--ml-pa-muted) !important;
      --focus-outlineColor: var(--ml-pa-focus) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} * {
      color: inherit !important;
      -webkit-text-fill-color: currentColor !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} :is(h1, h2, h3, h4, h5, h6) {
      color: var(--ml-pa-heading) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} a {
      color: var(--ml-pa-link) !important;
      text-decoration: underline !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} :is(blockquote, figcaption, small) {
      color: var(--ml-pa-muted) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} :is(pre, code, kbd, samp) {
      color: var(--ml-pa-fg) !important;
      background-color: var(--ml-pa-code) !important;
      border-color: var(--ml-pa-border) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} pre code {
      background-color: transparent !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} :is(table th, table td) {
      color: var(--ml-pa-fg) !important;
      background-color: transparent !important;
      border-color: var(--ml-pa-border) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} table th {
      background-color: var(--ml-pa-cell) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} blockquote {
      background-color: transparent !important;
      border-color: var(--ml-pa-border) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} hr {
      background-color: var(--ml-pa-border) !important;
    }
    ${PRESENTATION_APPEARANCE_SELECTOR} :is(a, button, input, select, [tabindex]):focus-visible {
      outline-color: var(--ml-pa-focus) !important;
    }
    /* Marp advanced background images keep their media layers; they are not recoloured here. */
  `;
}

function wrapInHtmlDocument(
  htmlContent: string,
  cssContent: string,
  theme: 'light' | 'dark',
  language = 'en',
  appearance: PresentationAppearance = DEFAULT_PRESENTATION_APPEARANCE,
  audienceMode = false,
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
    #deck-start, #deck-controls button, #deck-controls select {
      font: inherit; min-height: 2.75rem; padding: 0.4rem 0.75rem;
      background: ButtonFace; color: ButtonText; border: 1px solid ButtonText;
      border-radius: 0.25rem; cursor: pointer;
    }
    #deck-controls label { display: inline-flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 0.4rem; max-width: 100%; }
    #deck-controls select { cursor: default; min-width: 0; max-width: min(22rem, 100%); }
    #deck-start { margin-bottom: 1rem; }
    #deck-start, #deck-controls { color-scheme: ${theme}; }
    #deck-controls button[aria-disabled="true"] { color: GrayText; cursor: default; }
    #deck-start:focus-visible, #deck-controls button:focus-visible, #deck-controls select:focus-visible { outline: 3px solid Highlight; outline-offset: 3px; }
    #deck-controls { background: Canvas; color: CanvasText; padding: 0.5rem; border-top: 1px solid CanvasText; }
    #deck-controls:not([hidden]) { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 0.75rem; }
    #deck-position { min-width: 6rem; text-align: center; }
    #deck-content:focus-visible { outline: 3px solid Highlight; outline-offset: -3px; }

    body.presentation-mode { display: flex; flex-direction: column; height: 100vh; padding: 0; background-color: #000; overflow: auto; }
    body.presentation-mode #deck-content { flex: 1; min-height: 0; }
    body.presentation-mode .marpit { display: block; height: 100%; width: 100%; gap: 0; }
    body.presentation-mode .marpit > svg { display: none; width: 100%; height: 100%; max-width: none; border-radius: 0; box-shadow: none; }
    body.presentation-mode .marpit > svg.active { display: block; }
    body.audience-mode #deck-controls { display: none !important; }
    @media (forced-colors: active) {
      #deck-controls { border-color: CanvasText; }
    }
    @media print {
      #deck-start, #deck-controls { display: none !important; }
    }
    ${presentationAppearanceStyles()}
  </style>
</head>
<body data-presentation-appearance="${normalizePresentationAppearance(appearance)}"${audienceMode ? ' class="audience-mode"' : ''}>
  <button id="deck-start" type="button" hidden>Present slides</button>
  <main id="deck-content" aria-label="Slides" tabindex="-1">
    ${htmlContent}
  </main>
  <nav id="deck-controls" aria-label="Presentation controls" hidden>
    <button id="deck-previous" type="button">Previous slide</button>
    <span id="deck-position" role="status" aria-atomic="true"></span>
    <button id="deck-next" type="button">Next slide</button>
    <label for="deck-appearance">Presentation appearance
      <select id="deck-appearance">
        ${PRESENTATION_APPEARANCE_OPTIONS.map(option => `<option value="${option.value}">${option.label}</option>`).join('\n        ')}
      </select>
    </label>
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
      const appearanceSelect = document.getElementById('deck-appearance');
      const appearanceValues = ${JSON.stringify([...PRESENTATION_APPEARANCE_OPTIONS.map(option => option.value)])};
      let currentSlideIndex = 0;
      let isPresentation = false;
      let audienceSlideReady = false;

      start.hidden = isEmbedded || !svgs.length;
      document.body.classList.toggle('preview-mode', isEmbedded);

      function contentSection(svg) {
        const sections = Array.from(svg.querySelectorAll('foreignObject > section'));
        return sections.find(section => {
          const mode = section.getAttribute('data-marpit-advanced-background');
          return mode !== 'background' && mode !== 'pseudo';
        }) || sections[0];
      }

      function measureSlideGeometry(svg, index) {
        const section = contentSection(svg);
        if (!section) return null;
        const rect = section.getBoundingClientRect();
        let minLeft = Infinity, minTop = Infinity, maxRight = -Infinity, maxBottom = -Infinity;
        const include = box => {
          if (!box || !box.width || !box.height) return;
          minLeft = Math.min(minLeft, box.left);
          minTop = Math.min(minTop, box.top);
          maxRight = Math.max(maxRight, box.right);
          maxBottom = Math.max(maxBottom, box.bottom);
        };
        for (const child of Array.from(section.children)) {
          const style = getComputedStyle(child);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          include(child.getBoundingClientRect());
        }
        const range = document.createRange();
        for (const node of Array.from(section.childNodes)) {
          if (node.nodeType === Node.TEXT_NODE && (node.textContent || '').trim()) {
            range.selectNodeContents(node);
            include(range.getBoundingClientRect());
          }
        }
        const width = rect.width || 1;
        const height = rect.height || 1;
        const clampRatio = value => Math.max(0, Math.min(2, value));
        return {
          slideIndex: index,
          scrollWidth: section.scrollWidth,
          scrollHeight: section.scrollHeight,
          clientWidth: section.clientWidth,
          clientHeight: section.clientHeight,
          contentBottomRatio: Number.isFinite(maxBottom) ? clampRatio((maxBottom - rect.top) / height) : 0,
          contentRightRatio: Number.isFinite(maxRight) ? clampRatio((maxRight - rect.left) / width) : 0,
          contentHeightRatio: Number.isFinite(maxBottom) ? clampRatio((maxBottom - minTop) / height) : 0,
        };
      }

      function measureAllSlides() {
        const preview = document.body.classList.contains('preview-mode');
        const presenting = document.body.classList.contains('presentation-mode');
        if (preview) document.body.classList.remove('preview-mode');
        if (presenting) document.body.classList.remove('presentation-mode');
        let measurements;
        try {
          measurements = svgs.map((svg, index) => measureSlideGeometry(svg, index)).filter(Boolean);
        } finally {
          if (preview) document.body.classList.add('preview-mode');
          if (presenting) document.body.classList.add('presentation-mode');
        }
        return measurements;
      }

      function parseComputedColor(value) {
        if (!value.startsWith('rgb')) return null;
        const open = value.indexOf('('), close = value.lastIndexOf(')');
        if (open < 0 || close < open) return null;
        const parts = value.slice(open + 1, close).split(',').map(part => parseFloat(part));
        if (parts.length < 3 || parts.some(part => !Number.isFinite(part))) return null;
        return [parts[0], parts[1], parts[2], parts.length >= 4 ? parts[3] : 1];
      }

      function contrastLuminance(rgb) {
        const channel = value => {
          const n = Math.max(0, Math.min(255, value)) / 255;
          return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
      }

      function contrastRatio(foreground, background) {
        const a = contrastLuminance(foreground), b = contrastLuminance(background);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      }

      function backgroundFor(element, section) {
        let color = null;
        let uncertain = '';
        let node = element;
        while (node && section.contains(node)) {
          const style = getComputedStyle(node);
          if (style.backgroundImage && style.backgroundImage !== 'none') uncertain = uncertain || 'a gradient or background image';
          if (Number(style.opacity) < 1) uncertain = uncertain || 'a translucent element';
          for (const pseudo of ['::before', '::after']) {
            const pseudoStyle = getComputedStyle(node, pseudo);
            if (pseudoStyle.content && pseudoStyle.content !== 'none' && pseudoStyle.content !== 'normal') {
              if (pseudoStyle.backgroundImage && pseudoStyle.backgroundImage !== 'none') uncertain = uncertain || 'a decorative pseudo-element background';
              if (Number(pseudoStyle.opacity) < 1) uncertain = uncertain || 'a translucent pseudo-element';
            }
          }
          if (!color) {
            const bg = parseComputedColor(style.backgroundColor);
            if (bg && bg[3] > 0) {
              if (bg[3] < 0.999) uncertain = uncertain || 'a semi-transparent background colour';
              else color = bg;
            }
          }
          if (node === section) break;
          node = node.parentElement;
        }
        if (!color) return { color: null, uncertain: uncertain || 'no solid background colour was found' };
        return { color, uncertain };
      }

      function measureSlideContrast(svg, index) {
        const result = { slideIndex: index, sampled: 0, lowCount: 0, uncertainCount: 0, low: [], uncertain: [] };
        const section = contentSection(svg);
        if (!section) return result;
        const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
        const outerSvg = section.closest('svg');
        let node;
        while ((node = walker.nextNode())) {
          const text = (node.nodeValue || '').replace(/\\s+/g, ' ').trim();
          if (text.length < 2) continue;
          const element = node.parentElement;
          if (!element || element.closest('script, style, .MathJax')) continue;
          const nestedSvg = element.closest('svg');
          if (nestedSvg && nestedSvg !== outerSvg) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          if (!range.getClientRects().length) continue;
          const style = getComputedStyle(element);
          if (style.display === 'none' || style.visibility === 'hidden') continue;
          result.sampled += 1;
          const foreground = parseComputedColor(style.color);
          const background = backgroundFor(element, section);
          if (!foreground || !background.color || background.uncertain) {
            result.uncertainCount += 1;
            if (result.uncertain.length < 4) {
              result.uncertain.push({
                text: text.slice(0, 70),
                reason: background.uncertain || 'an unsupported computed colour syntax',
              });
            }
            continue;
          }
          const ratio = contrastRatio(foreground, background.color);
          const fontSize = parseFloat(style.fontSize);
          const weight = parseInt(style.fontWeight, 10) || 400;
          const largeText = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
          const threshold = largeText ? 3 : 4.5;
          if (ratio < threshold - 0.005) {
            result.lowCount += 1;
            if (result.low.length < 4) {
              result.low.push({ text: text.slice(0, 70), ratio: Math.round(ratio * 100) / 100, threshold, largeText });
            }
          }
        }
        return result;
      }

      function measureAllContrast() {
        const preview = document.body.classList.contains('preview-mode');
        const presenting = document.body.classList.contains('presentation-mode');
        if (preview) document.body.classList.remove('preview-mode');
        if (presenting) document.body.classList.remove('presentation-mode');
        let measurements;
        try {
          measurements = svgs.map((svg, index) => measureSlideContrast(svg, index));
        } finally {
          if (preview) document.body.classList.add('preview-mode');
          if (presenting) document.body.classList.add('presentation-mode');
        }
        return measurements;
      }

      function updateSlides() {
        svgs.forEach((svg, index) => {
          svg.classList.toggle('active', index === currentSlideIndex);
        });
        previous.setAttribute('aria-disabled', String(currentSlideIndex === 0 || !svgs.length));
        next.setAttribute('aria-disabled', String(currentSlideIndex >= svgs.length - 1));
        position.textContent = 'Slide ' + (currentSlideIndex + 1) + ' of ' + svgs.length;
        if (audienceSlideReady && isEmbedded && document.body.classList.contains('audience-mode')) {
          window.parent.postMessage({ type: 'audience-slide', index: currentSlideIndex }, '*');
        }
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

      function setPresentationAppearance(value) {
        const appearance = appearanceValues.includes(value) ? value : 'original';
        document.body.dataset.presentationAppearance = appearance;
        appearanceSelect.value = appearance;
      }

      appearanceSelect.value = document.body.dataset.presentationAppearance || 'original';
      appearanceSelect.addEventListener('change', () => {
        setPresentationAppearance(appearanceSelect.value);
        if (isEmbedded) window.parent.postMessage({
          type: 'presentation-appearance',
          appearance: document.body.dataset.presentationAppearance,
        }, '*');
      });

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
          audienceSlideReady = true;
          updateSlides();
          if (!isPresentation) window.scrollTo(0, 0);
        }
        else if (e.data?.type === 'preview-presentation-appearance') {
          if (appearanceValues.includes(e.data.appearance)) setPresentationAppearance(e.data.appearance);
        }
        else if (e.data?.type === 'request-layout-report') {
          const requestId = Number(e.data.requestId);
          if (!Number.isFinite(requestId)) return;
          window.parent.postMessage({ type: 'layout-report', requestId, measurements: measureAllSlides() }, '*');
        }
        else if (e.data?.type === 'request-contrast-report') {
          const requestId = Number(e.data.requestId);
          if (!Number.isFinite(requestId)) return;
          window.parent.postMessage({ type: 'contrast-report', requestId, slides: measureAllContrast() }, '*');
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
      if (isEmbedded && document.body.classList.contains('audience-mode')) {
        enterPresentation();
        window.parent.postMessage({ type: 'audience-ready' }, '*');
      }
    })();
  </script>
</body>
</html>`;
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

/** Theme and size information read directly from the Marp renderer, not a hardcoded list. */
export interface MarpThemeSummary {
  name: string;
  width: number;
  height: number;
  sizes: { name: string; width: number; height: number }[];
}

let themeCatalog: MarpThemeSummary[] | null = null;

export async function getMarpThemeCatalog(): Promise<MarpThemeSummary[]> {
  if (themeCatalog) return themeCatalog;
  const Marp = await getMarpClass();
  const marp = new Marp({
    html: false,
    script: false,
    emoji: { shortcode: true, unicode: true },
  });
  const parsePixels = (value: string | undefined): number => {
    const parsed = Number.parseInt(value ?? '', 10);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  themeCatalog = Array.from(marp.themeSet.themes()).map(theme => {
    const rawSizes = theme.meta?.size;
    const entries = Array.isArray(rawSizes) ? rawSizes : typeof rawSizes === 'string' ? [rawSizes] : [];
    const sizes = entries.flatMap(entry => {
      if (typeof entry !== 'string') return [];
      const [name, width, height] = entry.trim().split(/\s+/);
      const widthPx = parsePixels(width);
      const heightPx = parsePixels(height);
      return name && widthPx > 0 && heightPx > 0 ? [{ name, width: widthPx, height: heightPx }] : [];
    });
    return {
      name: theme.name,
      width: theme.widthPixel ?? parsePixels(theme.width),
      height: theme.heightPixel ?? parsePixels(theme.height),
      sizes,
    };
  });
  return themeCatalog;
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
