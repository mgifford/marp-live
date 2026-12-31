import { buildDeckOutline } from '../deck';
import { renderNativeMarp } from '../marp-native';
import { parseDeckMetadataFromSource } from '../metadata';
import type { SourceDiagnosticReport } from './contract';
import { buildSourceDiagnosticReport } from './source';

/**
 * Run source/token diagnostics from Markdown in Node or another headless
 * environment. Uses the existing Marp Core adapter; it does not create a
 * browser, DOM, Svelte component or second Markdown parser.
 */
export async function diagnoseMarkdown(markdown: string): Promise<SourceDiagnosticReport> {
  const native = await renderNativeMarp(markdown);
  const metadata = parseDeckMetadataFromSource(markdown);
  const deck = buildDeckOutline(
    native.slideTokens,
    native.comments,
    markdown.split(/\r\n|\r|\n/).length,
    metadata,
  );
  return buildSourceDiagnosticReport({
    markdown,
    slideTokens: native.slideTokens,
    deck,
  });
}
