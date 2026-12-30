import { describe, expect, it } from 'vitest';
import { renderNativeMarp } from '../marp-native';
import { documentLanguage, wrapInHtmlDocument } from '../presentation-html';
import marpSource from '../marp.ts?raw';
import nativeSource from '../marp-native.ts?raw';
import presentationSource from '../presentation-html.ts?raw';
import diagnosticsSource from '../presentation-diagnostics.ts?raw';
import reviewServiceSource from '../review-service.ts?raw';

describe('renderer adapter and presentation document boundaries', () => {
  it('returns the typed native Marp render result from one adapter entry', async () => {
    const result = await renderNativeMarp('# Boundary\n\n<!-- notes: Native note -->\n\n---\n\n## Second');
    expect(result.html).toContain('<section');
    expect(result.css.length).toBeGreaterThan(0);
    expect(result.slideTokens).toHaveLength(2);
    expect(result.comments.flat().join(' ')).toContain('Native note');
  });

  it('builds the standalone document without importing the adapter in its public contract', () => {
    const html = wrapInHtmlDocument('<section id="slide">Readable</section>', 'section { color: #111111; }', 'light', documentLanguage('fr-ca'), 'dark', true);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.documentElement.lang).toBe('fr-CA');
    expect(doc.body.getAttribute('data-presentation-appearance')).toBe('dark');
    expect(doc.body.classList.contains('audience-mode')).toBe(true);
    expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toContain("default-src 'none'");
    expect(html).toContain('Readable');
  });

  it('keeps the adapter, document builder and orchestrator source boundaries separate', () => {
    expect(nativeSource).toContain('new Marp(');
    expect(nativeSource).not.toContain('wrapInHtmlDocument');
    expect(presentationSource).toContain('export function wrapInHtmlDocument(');
    expect(presentationSource).not.toContain('@marp-team/marp-core');
    expect(presentationSource).not.toContain('measureAllContrast');
    expect(presentationSource).not.toContain('measureAllSlides');
    expect(presentationSource).not.toContain('request-contrast-report');
    expect(diagnosticsSource).toContain('measureAllContrast');
    expect(diagnosticsSource).toContain('request-contrast-report');
    expect(marpSource).toContain("from './marp-native'");
    expect(marpSource).not.toContain('presentation-diagnostics');
    expect(marpSource).not.toContain('new Marp(');
    expect(marpSource).not.toContain('<!DOCTYPE html>');
    expect(marpSource).not.toContain('reviewDeck');
    expect(reviewServiceSource).toContain('reviewDeck');
  });
});
