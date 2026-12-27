/**
 * Render Markdown to HTML slides using a non-blocking strategy
 * Uses requestIdleCallback to prevent main thread blocking
 */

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
    throw new Error('Failed to load Marp Core');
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

function wrapInHtmlDocument(htmlContent: string, cssContent: string, theme: 'light' | 'dark'): string {
    const bgColor = theme === 'dark' ? '#1e1e1e' : '#e0e0e0';
    const textColor = theme === 'dark' ? '#e0e0e0' : '#333';
    // Author CSS must stay in the style element even if it contains HTML-like text.
    const safeCss = cssContent.replace(/<\/style/gi, match => '\\3c ' + match.slice(1));
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src https: data: blob:; font-src https: data:; base-uri 'none'; form-action 'none'; object-src 'none'">
  <title>Marp Slides</title>
  <style>
    ${safeCss}
    /* Basic styles for preview */
    body { background-color: ${bgColor}; color: ${textColor}; margin: 0; padding: 2rem; }
    .mermaid-diagram { display: block; max-width: 100%; max-height: 100%; margin-inline: auto; }
    
/* Enhance the visual of slides in the preview window */
    .marpit { display: flex; flex-direction: column; align-items: center; gap: 2rem; }
    .marpit > svg { box-shadow: 0 10px 30px rgba(0,0,0,0.2); border-radius: 8px; width: 100%; max-width: 1000px; height: auto; background-color: #fff; }

    /* Presentation mode */
    body.presentation-mode { padding: 0; background-color: #000; overflow: hidden; }
    body.presentation-mode .marpit { display: block; height: 100vh; width: 100vw; gap: 0; }
    body.presentation-mode .marpit > svg { display: none; width: 100vw; height: 100vh; max-width: none; border-radius: 0; box-shadow: none; object-fit: contain; }
    body.presentation-mode .marpit > svg.active { display: block; }
  </style>
</head>
<body>
  ${htmlContent}
  <script nonce="${nonce}">
    (function() {
      let currentSlideIndex = 0;
      let svgs = [];
      let isPresentation = false;

      function updateSlides() {
        svgs.forEach((svg, index) => {
          if (index === currentSlideIndex) {
            svg.classList.add('active');
          } else {
            svg.classList.remove('active');
          }
        });
      }

      window.addEventListener('message', (e) => {
        if (window.parent === window || e.source !== window.parent) return;
        if (e.data && e.data.type === 'enter-fullscreen') {
          svgs = document.querySelectorAll('.marpit > svg');
          if (!svgs.length || isPresentation) return;
          
          let minDistance = Infinity;
          svgs.forEach((svg, index) => {
            const rect = svg.getBoundingClientRect();
            const distance = Math.abs(rect.top);
            if (distance < minDistance) {
              minDistance = distance;
              currentSlideIndex = index;
            }
          });
          isPresentation = true;
          document.body.classList.add('presentation-mode');
          updateSlides();
        } else if (e.data && e.data.type === 'exit-fullscreen') {
          isPresentation = false;
          document.body.classList.remove('presentation-mode');
          svgs.forEach(svg => svg.classList.remove('active'));
          if (svgs[currentSlideIndex]) {
             svgs[currentSlideIndex].scrollIntoView({ behavior: 'auto', block: 'center' });
          }
        }
      });

      document.addEventListener('keydown', (e) => {
        if (!isPresentation || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        if (e.target instanceof Element && e.target.closest('a, button, input, textarea, select, [contenteditable]') && e.key !== 'Escape') return;

        if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ' ' || e.key === 'PageDown') {
          e.preventDefault();
          currentSlideIndex = Math.min(currentSlideIndex + 1, svgs.length - 1);
          updateSlides();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
          e.preventDefault();
          currentSlideIndex = Math.max(currentSlideIndex - 1, 0);
          updateSlides();
        } else if (e.key === 'Home') {
          e.preventDefault();
          currentSlideIndex = 0;
          updateSlides();
        } else if (e.key === 'End') {
          e.preventDefault();
          currentSlideIndex = svgs.length - 1;
          updateSlides();
        } else if (e.key === 'Escape') {
          // Tell parent to exit fullscreen just in case
          window.parent.postMessage({ type: 'exit-fullscreen-request' }, '*');
        }
      });
      
      document.addEventListener('click', (e) => {
         if (!isPresentation || e.defaultPrevented || window.getSelection()?.toString()) return;
         if (e.target instanceof Element && e.target.closest('a, button, input, textarea, select, [contenteditable]')) return;
         if (e.clientX < window.innerWidth * 0.2) {
             currentSlideIndex = Math.max(currentSlideIndex - 1, 0);
         } else {
             currentSlideIndex = Math.min(currentSlideIndex + 1, svgs.length - 1);
         }
         updateSlides();
      });
    })();
  </script>
</body>
</html>`;
}

/**
 * Render slides during idle time to avoid blocking the main thread
 */
export function renderMarp(
  markdown: string,
  theme: 'light' | 'dark' = 'light'
): Promise<string> {
  return new Promise((resolve, reject) => {
    const render = async (): Promise<void> => {
      try {
        const Marp = await getMarpClass();
        const marp = new Marp({ html: false, script: false });
        const result = marp.render(markdown);
        const template = document.createElement('template');
        template.innerHTML = result.html;
        const customStyles = extractCustomStyles(template.content);
        await renderMermaidDiagrams(template.content);
        resolve(wrapInHtmlDocument(template.innerHTML, result.css + '\n' + customStyles, theme));
      } catch (error) {
        reject(error);
      }
    };

    if (typeof requestIdleCallback === 'undefined') void render();
    else requestIdleCallback(() => void render(), { timeout: 1000 });
  });
}
