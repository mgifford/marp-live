import type { DeckOutline, DeckSlide } from './deck';
import { renderDeck } from './marp';
import { presentationDocumentTitle } from './presentation-title';

export type HandoutLayout = 'one-up' | 'four-up';

export interface HandoutOptions {
  notes: boolean;
  resources: boolean;
  script: boolean;
  layout: HandoutLayout;
}

export const DEFAULT_HANDOUT_OPTIONS: HandoutOptions = { notes: false, resources: false, script: false, layout: 'one-up' };

export function normalizeHandoutOptions(value: unknown): HandoutOptions {
  const candidate = value && typeof value === 'object' ? value as Partial<HandoutOptions> : {};
  return {
    notes: candidate.notes === true,
    resources: candidate.resources === true,
    script: candidate.script === true,
    layout: candidate.layout === 'four-up' ? 'four-up' : 'one-up',
  };
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

function block(text: string): string {
  return escapeHtml(text).replace(/\r\n|\r|\n/g, '<br>');
}

function slideTitle(slide: DeckSlide, index: number): string {
  return slide.title?.trim() || `Untitled slide ${index + 1}`;
}

function supportSection(label: string, items: string[], empty: string): string {
  const content = items.length > 0
    ? items.map(item => `<p>${block(item)}</p>`).join('')
    : `<p>${escapeHtml(empty)}</p>`;
  return `<section class="handout-support"><h3>${escapeHtml(label)}</h3>${content}</section>`;
}

function anonymousNonce(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function rewriteSlideIds(section: HTMLElement, index: number, doc: Document): string {
  const map = new Map<string, string>();
  for (const element of Array.from(section.querySelectorAll<HTMLElement>('[id]'))) {
    const old = element.id;
    if (!old) continue;
    const next = `handout-slide-${index + 1}-${old}`;
    element.id = next;
    map.set(old, next);
  }
  for (const anchor of Array.from(section.querySelectorAll<HTMLAnchorElement>('a[href^="#"]'))) {
    const old = anchor.getAttribute('href')?.slice(1) ?? '';
    const next = map.get(old);
    if (next) anchor.setAttribute('href', `#${next}`);
  }
  const headings = Array.from(section.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'));
  for (const heading of headings) {
    const level = Math.min(6, Number(heading.tagName.slice(1)) + 1);
    const replacement = doc.createElement(`h${level}`);
    for (const attribute of Array.from(heading.attributes)) replacement.setAttribute(attribute.name, attribute.value);
    replacement.innerHTML = heading.innerHTML;
    heading.replaceWith(replacement);
  }
  const first = section.querySelector<HTMLElement>('h1,h2,h3,h4,h5,h6');
  if (first) {
    first.id = `handout-slide-${index + 1}-heading`;
    return first.id;
  }
  const fallback = doc.createElement('h2');
  fallback.id = `handout-slide-${index + 1}-heading`;
  fallback.textContent = `Slide ${index + 1}`;
  section.prepend(fallback);
  return fallback.id;
}

function slideContent(doc: Document, renderedHtml: string, index: number): { html: string; headingId: string } {
  const source = new DOMParser().parseFromString(renderedHtml, 'text/html');
  const svg = source.querySelectorAll('#deck-content .marpit > svg')[index];
  const sections = Array.from(svg?.querySelectorAll<HTMLElement>('foreignObject > section') ?? []);
  const section = sections.find(candidate => {
    const mode = candidate.getAttribute('data-marpit-advanced-background');
    return mode !== 'background' && mode !== 'pseudo';
  }) ?? sections[0];
  if (!section) throw new Error(`The handout could not find Marp slide ${index + 1}.`);
  const clone = section.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  const headingId = rewriteSlideIds(clone, index, doc);
  return { html: clone.innerHTML, headingId };
}

const HANDOUT_CSS = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f3f4f6; color: #111827; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.5; }
  .handout-page { max-width: 72rem; margin: 0 auto; padding: 2rem; }
  .handout-header { padding: 1rem 0 1.5rem; border-bottom: 2px solid #334155; }
  .handout-kicker { margin: 0; color: #475569; font-size: 0.8rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; }
  .handout-header h1 { margin: 0.25rem 0; font-size: clamp(1.8rem, 4vw, 2.7rem); line-height: 1.15; }
  .handout-meta { margin: 0; color: #475569; }
  .handout-toc { margin: 1.25rem 0; }
  .handout-toc ol { padding-left: 1.4rem; }
  .handout-toc a { color: #1d4ed8; }
  .handout-slide { margin: 1.5rem 0; padding: 1.25rem; border: 1px solid #94a3b8; border-radius: 0.5rem; background: #ffffff; break-inside: avoid; }
  .handout-slide-number { margin: 0 0 0.5rem; color: #475569; font-size: 0.8rem; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; }
  .handout-slide-content { font-size: 1rem; }
  .handout-slide-content > :first-child { margin-top: 0; }
  .handout-slide-content :is(h1, h2, h3, h4, h5, h6) { line-height: 1.25; }
  .handout-slide-content a { color: #1d4ed8; }
  .handout-slide-content img { max-width: 100%; height: auto; }
  .handout-slide-content pre { overflow: auto; padding: 0.75rem; background: #f1f5f9; }
  .handout-slide-content table { border-collapse: collapse; width: 100%; }
  .handout-slide-content th, .handout-slide-content td { border: 1px solid #64748b; padding: 0.3rem 0.5rem; text-align: left; }
  .handout-slide-content blockquote { margin-left: 0; padding-left: 1rem; border-left: 4px solid #475569; }
  .handout-support { margin-top: 1rem; padding: 0.75rem 1rem; border-left: 4px solid #475569; background: #f8fafc; }
  .handout-support h3 { margin: 0.5rem 0 0.25rem; font-size: 0.95rem; }
  .handout-support p { margin: 0.4rem 0; }
  .handout-actions { display: flex; flex-wrap: wrap; gap: 0.75rem; margin: 1rem 0; }
  .handout-actions button { min-height: 2.75rem; padding: 0.4rem 0.75rem; border: 1px solid #334155; border-radius: 0.3rem; background: #ffffff; color: #111827; font: inherit; }
  .handout-footer { margin-top: 2rem; padding-top: 1rem; border-top: 1px solid #94a3b8; color: #475569; font-size: 0.85rem; }
  body.forced-colors { color-scheme: none; }
  @media (forced-colors: active) {
    .handout-slide, .handout-support, .handout-actions button { border-color: CanvasText; }
  }
  @media print {
    body { background: #ffffff; color: #000000; }
    .handout-page { max-width: none; padding: 0; }
    .handout-actions, .handout-toc, .handout-footer { display: none !important; }
    .handout-header { display: none !important; }
    .handout-slide { border: 0; border-radius: 0; padding: 0; }
    body { font-family: Georgia, "Times New Roman", Times, serif; font-size: 12pt; line-height: 1.5; }
    p, li, td, th { orphans: 3; widows: 3; }
    h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
    figure, img, svg, table, pre, blockquote { max-width: 100%; break-inside: avoid; page-break-inside: avoid; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .handout-slide-content a, .handout-toc a { color: inherit; }
    .handout-slide-content a[href]:not([href^="#"]):not([href^="javascript:"])::after {
      content: " (" attr(href) ")"; font-size: 0.85em; overflow-wrap: anywhere; word-break: break-word;
    }
    .handout-support { break-inside: avoid; page-break-inside: avoid; }
    .handout-sheet { break-after: page; page-break-after: always; }
    .handout-sheet:last-of-type { break-after: auto; page-break-after: auto; }
    .handout-layout-one-up .handout-slide { margin: 0; break-inside: auto; font-size: 12pt; }
    .handout-layout-four-up .handout-sheet { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6mm; align-items: start; }
    .handout-layout-four-up .handout-slide { margin: 0; padding: 3mm; border: 1px solid #64748b; break-inside: avoid; font-size: 8.5pt; }
    .handout-layout-four-up .handout-slide-number { margin-bottom: 1mm; font-size: 7pt; }
    .handout-layout-four-up .handout-slide-content :is(h1, h2, h3, h4, h5, h6) { margin-block: 0.25em; }
    .handout-layout-four-up .handout-slide-content img { max-height: 28mm; width: auto; max-width: 100%; object-fit: contain; }
    .handout-layout-four-up .handout-support { margin-top: 2mm; padding: 1mm 2mm; font-size: 7.5pt; }
    .handout-layout-four-up .handout-support h3 { margin: 0.2em 0; font-size: 8pt; }
    .handout-layout-four-up .handout-support p { margin: 0.2em 0; }
  }
`;

/** Build a standalone text-oriented handout from the current snapshot and its public slides. */
/** Inputs for building a handout once a caller already has the rendered deck and public HTML. */
export interface RenderedHandoutSource {
  deck: DeckOutline;
  /** Fully wrapped public HTML from renderDeck(audienceMarkdown). Never use an unprojected render for public slides. */
  publicHtml: string;
}

/** Build handout HTML synchronously from an already-rendered public deck. */
export function buildHandoutDocumentFromRendered({ deck, publicHtml }: RenderedHandoutSource, rawOptions: unknown): string {
  const options = normalizeHandoutOptions(rawOptions);
  const doc = new DOMParser().parseFromString(publicHtml, 'text/html');
  const title = deck.title.trim() || 'Untitled deck';
  const language = doc.documentElement.lang || 'en';
  const nonce = anonymousNonce();
  const metadata = deck.metadata;
  const metaParts = [metadata.subtitle, metadata.date, metadata.location, metadata.speakers?.replace(/;/g, ' · ')].filter((value): value is string => Boolean(value?.trim()));
  const slideHtml: string[] = [];
  for (let index = 0; index < deck.slides.length; index += 1) {
    const slide = deck.slides[index];
    const content = slideContent(doc, publicHtml, index);
    const support = [
      options.notes ? supportSection('Speaker notes', slide.notes, 'No speaker notes for this slide.') : '',
      options.resources ? supportSection('References and resources', slide.resources, 'No references or resources for this slide.') : '',
      options.script ? supportSection('Presentation script', slide.script, 'No presentation script for this slide.') : '',
    ].join('');
    slideHtml.push(`<article class="handout-slide" id="handout-slide-${index + 1}" aria-labelledby="${content.headingId}">
      <p class="handout-slide-number">Slide ${index + 1} of ${deck.slides.length}</p>
      <div class="handout-slide-content">${content.html}</div>
      ${support}
    </article>`);
  }
  const toc = deck.slides.map((slide, index) =>
    `<li><a href="#handout-slide-${index + 1}">Slide ${index + 1}: ${escapeHtml(slideTitle(slide, index))}</a></li>`,
  ).join('');
  const headingId = 'handout-title';
  const perSheet = options.layout === 'four-up' ? 4 : 1;
  const sheets: string[] = [];
  for (let start = 0; start < slideHtml.length; start += perSheet) {
    sheets.push(`<section class="handout-sheet" aria-label="Handout page ${sheets.length + 1}">${slideHtml.slice(start, start + perSheet).join('')}</section>`);
  }
  return `<!DOCTYPE html>
<html lang="${escapeHtml(language)}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src https: data: blob:; font-src https: data:; base-uri 'none'; form-action 'none'; object-src 'none'">
  <title>${escapeHtml(presentationDocumentTitle('Handout', title))}</title>
  <style>
    @page { ${options.layout === 'four-up' ? 'size: landscape; ' : ''}margin: 20mm; }
    ${HANDOUT_CSS}
  </style>
</head>
<body class="handout-layout-${options.layout}">
  <div class="handout-page handout-page--${options.layout}">
    <header class="handout-header">
      <p class="handout-kicker">Accessible handout</p>
      <h1 id="${headingId}">${escapeHtml(title)}</h1>
      ${metaParts.length ? `<p class="handout-meta">${escapeHtml(metaParts.join(' · '))}</p>` : ''}
    </header>
    <div class="handout-actions">
      <button id="handout-print" type="button">Print or save as PDF</button>
    </div>
    <nav class="handout-toc" aria-label="Handout contents"><h2>Contents</h2><ol>${toc}</ol></nav>
    <main class="handout-main handout-layout-${options.layout}" aria-labelledby="${headingId}">
      ${sheets.join('\n')}
    </main>
    <footer class="handout-footer">Generated by Marp Live from the current snapshot. Slide content remains authored; check links, images and complex diagrams in this printed context.</footer>
  </div>
  <script nonce="${nonce}">document.getElementById('handout-print')?.addEventListener('click', function () { window.print(); });</script>
</body>
</html>
`;
}

/** Build a standalone text-oriented handout from the current snapshot and its public slides. */
export async function buildHandoutDocument(
  markdown: string,
  rawOptions: unknown,
  projectAssets?: ReadonlyMap<string, string>,
): Promise<string> {
  const rendered = await renderDeck(markdown, 'light', undefined, false, { enhanceMermaid: false });
  const publicRender = await renderDeck(rendered.audienceMarkdown, 'light', undefined, false, { projectAssets });
  return buildHandoutDocumentFromRendered({ deck: rendered.deck, publicHtml: publicRender.html }, rawOptions);
}

function noteSection(label: string, items: string[], empty: string): string[] {
  return [`### ${label}`, '', ...(items.length > 0 ? items : [empty]), ''];
}

/** A separate, plain-Markdown speaker notes file; speaker material is explicit opt-in. */
export function buildSpeakerNotesMarkdown(deck: DeckOutline, rawOptions: unknown): string {
  const options = normalizeHandoutOptions(rawOptions);
  const lines: string[] = [`# Speaker notes — ${deck.title.trim() || 'Untitled deck'}`, '', 'Generated by Marp Live from the current snapshot.', ''];
  for (let index = 0; index < deck.slides.length; index += 1) {
    const slide = deck.slides[index];
    lines.push(`## Slide ${index + 1} — ${slideTitle(slide, index)}`, '');
    if (options.notes) lines.push(...noteSection('Speaker notes', slide.notes, 'No speaker notes for this slide.'));
    if (options.resources) lines.push(...noteSection('References and resources', slide.resources, 'No references or resources for this slide.'));
    if (options.script) lines.push(...noteSection('Presentation script', slide.script, 'No presentation script for this slide.'));
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

/** Render the current source and build the separate speaker-notes Markdown file. */
export async function buildSpeakerNotesDocument(markdown: string, rawOptions: unknown): Promise<string> {
  const rendered = await renderDeck(markdown, 'light', undefined, false, { enhanceMermaid: false });
  return buildSpeakerNotesMarkdown(rendered.deck, rawOptions);
}
