import { describe, expect, it } from 'vitest';
import { renderDeck } from '../marp';
import { PRESENTATION_DIAGNOSTICS_SCRIPT } from '../presentation-diagnostics';
import { wrapInHtmlDocument } from '../presentation-html';
import previewSource from '../../components/Preview.svelte?raw';

function scripts(html: string): HTMLScriptElement[] {
  return Array.from(new DOMParser().parseFromString(html, 'text/html').querySelectorAll('script'));
}

describe('editor-only presentation diagnostics', () => {
  it('omits DOM diagnostics from default public renders and includes them only when requested', async () => {
    const standard = await renderDeck('# Default render');
    expect(standard.html).not.toContain('request-layout-report');
    expect(standard.html).not.toContain('request-contrast-report');

    const withDiagnostics = await renderDeck('# Editor render', 'light', undefined, false, {
      diagnosticsScript: PRESENTATION_DIAGNOSTICS_SCRIPT,
    });
    expect(withDiagnostics.html).toContain('request-layout-report');
    expect(withDiagnostics.html).toContain('request-contrast-report');
    expect(scripts(withDiagnostics.html)).toHaveLength(1);
  });

  it('appends opt-in diagnostics inside the existing nonce-protected runtime script', () => {
    const standard = wrapInHtmlDocument('<section id="slide">Readable</section>', 'section { color: #111; }', 'light');
    expect(scripts(standard)).toHaveLength(1);
    expect(standard).not.toContain('window.__diagnostics = true');

    const withDiagnostics = wrapInHtmlDocument('<section id="slide">Readable</section>', 'section { color: #111; }', 'light', 'en', 'original', false, {
      diagnosticsScript: 'window.__diagnostics = true;',
    });
    const parsed = scripts(withDiagnostics);
    expect(parsed).toHaveLength(1);
    const nonce = parsed[0]?.getAttribute('nonce');
    expect(nonce).toMatch(/^[a-f0-9]{32}$/);
    expect(withDiagnostics).toContain(`script-src 'nonce-${nonce}'`);
    expect(parsed[0]?.textContent).toContain('window.__diagnostics = true;');
  });

  it('keeps the editor preview as the application opt-in', () => {
    expect(previewSource).toContain('PRESENTATION_DIAGNOSTICS_SCRIPT');
    expect(previewSource).toContain('diagnosticsScript: PRESENTATION_DIAGNOSTICS_SCRIPT');
  });
});
