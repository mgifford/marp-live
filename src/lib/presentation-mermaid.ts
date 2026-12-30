/**
 * Enhance only actual Mermaid code fences after Marp has parsed Markdown.
 * The generated SVG is loaded as an image, not as executable inline markup.
 */
export async function renderMermaidDiagrams(fragment: DocumentFragment): Promise<void> {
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
