import privacyFixture from '../../../tests/fixtures/export-privacy.md?raw';
import workshop from '../../../docs/examples/accessible-workshop.md?raw';
import { describe, expect, it } from 'vitest';
import { buildHandoutDocument, buildSpeakerNotesMarkdown, normalizeHandoutOptions } from '../export-handout';
import { renderDeck } from '../marp';
import { buildSpeakerNotesDocument } from '../export-handout';

const OPTIONS_OFF = { notes: false, resources: false, script: false };
const OPTIONS_ON = { notes: true, resources: true, script: true };

describe('accessible handout and speaker notes exports', () => {
  it('builds a semantic handout with only the public content and opt-in speaker material', async () => {
    const publicHtml = await buildHandoutDocument(privacyFixture, OPTIONS_OFF);
    const allHtml = await buildHandoutDocument(privacyFixture, OPTIONS_ON);
    expect(publicHtml).not.toContain('PRIVATE_NOTES_SENTINEL');
    expect(publicHtml).not.toContain('PRIVATE_RESOURCES_SENTINEL');
    expect(publicHtml).not.toContain('PRIVATE_SCRIPT_SENTINEL');
    expect(publicHtml).not.toContain('Speaker notes');
    expect(allHtml).toContain('PRIVATE_NOTES_SENTINEL');
    expect(allHtml).toContain('PRIVATE_RESOURCES_SENTINEL');
    expect(allHtml).toContain('PRIVATE_SCRIPT_SENTINEL');
    expect(allHtml).toContain('References and resources');
    expect(allHtml).toContain('Presentation script');
  });

  it('produces standalone semantic HTML with logical heading levels and no duplicate ids', async () => {
    const html = await buildHandoutDocument(privacyFixture, OPTIONS_ON);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.documentElement.lang).toBe('en');
    expect(doc.querySelector('h1#handout-title')?.textContent).toBe('Privacy export fixture');
    expect(doc.querySelectorAll('main .handout-slide')).toHaveLength(2);
    expect(doc.querySelectorAll('.handout-slide-content h1')).toHaveLength(0);
    expect(doc.querySelector('.handout-slide-content h2')?.textContent).toContain('Privacy export fixture');
    expect(doc.querySelector('nav.handout-toc a')?.getAttribute('href')).toBe('#handout-slide-1');
    const ids = Array.from(doc.querySelectorAll('[id]')).map(element => element.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(doc.querySelector('.handout-actions button')?.textContent).toBe('Print or save as PDF');
    expect(html).not.toContain('localStorage');
    expect(html).toContain('Content-Security-Policy');
  });

  it('shares the script nonce between the CSP and print control script', async () => {
    const html = await buildHandoutDocument(privacyFixture, OPTIONS_OFF);
    const cspNonce = /script-src 'nonce-([a-f0-9]+)'/.exec(html)?.[1];
    expect(cspNonce).toBeTruthy();
    expect(html).toContain(`<script nonce="${cspNonce}">`);
  });

  it('escapes authored titles and notes in the handout', async () => {
    const source = '---\nlang: en\ntitle: "<script>handout-title-attack</script>"\n---\n# Safe slide\n\n<!-- notes: <script>handout-notes-attack</script> -->';
    const html = await buildHandoutDocument(source, { notes: true, resources: false, script: false });
    expect(html).not.toContain('<script>handout-title-attack</script>');
    expect(html).not.toContain('<script>handout-notes-attack</script>');
    expect(html).toContain('&lt;script&gt;handout-title-attack&lt;/script&gt;');
    expect(html).toContain('&lt;script&gt;handout-notes-attack&lt;/script&gt;');
  });

  it('keeps speaker notes export filtered to the selected optional material', async () => {
    const rendered = await renderDeck(privacyFixture);
    const onlyNotes = buildSpeakerNotesMarkdown(rendered.deck, { notes: true, resources: false, script: false });
    expect(onlyNotes).toContain('# Speaker notes — Privacy export fixture');
    expect(onlyNotes).toContain('PRIVATE_NOTES_SENTINEL');
    expect(onlyNotes).not.toContain('PRIVATE_RESOURCES_SENTINEL');
    expect(onlyNotes).not.toContain('PRIVATE_SCRIPT_SENTINEL');
    expect(onlyNotes).toContain('## Slide 1 — Privacy export fixture');
    const all = await buildSpeakerNotesDocument(privacyFixture, OPTIONS_ON);
    expect(all).toContain('PRIVATE_RESOURCES_SENTINEL');
    expect(all).toContain('PRIVATE_SCRIPT_SENTINEL');
  });
});

describe('handout print layouts', () => {
  const five = ['# One', '---', '## Two', '---', '## Three', '---', '## Four', '---', '## Five'].join('\n');

  it('groups four slides per sheet and sets browser-chosen landscape rules only for four-up', async () => {
    const four = await buildHandoutDocument(five, { notes: false, resources: false, script: false, layout: 'four-up' });
    const fourDoc = new DOMParser().parseFromString(four, 'text/html');
    expect(fourDoc.body.className).toContain('handout-layout-four-up');
    expect(fourDoc.querySelectorAll('main .handout-sheet')).toHaveLength(2);
    expect(fourDoc.querySelectorAll('main .handout-sheet')[0]?.querySelectorAll('.handout-slide')).toHaveLength(4);
    expect(fourDoc.querySelectorAll('main .handout-sheet')[1]?.querySelectorAll('.handout-slide')).toHaveLength(1);
    expect(four).toContain('@page { size: landscape; margin: 20mm; }');
    const one = await buildHandoutDocument(five, { layout: 'one-up' });
    const oneDoc = new DOMParser().parseFromString(one, 'text/html');
    expect(oneDoc.querySelectorAll('main .handout-sheet')).toHaveLength(5);
    expect(one).toContain('@page { margin: 20mm; }');
  });

  it('normalizes missing or unknown layouts to one-up', () => {
    expect(normalizeHandoutOptions({ notes: true }).layout).toBe('one-up');
    expect(normalizeHandoutOptions({ layout: 'four-up' }).layout).toBe('four-up');
    expect(normalizeHandoutOptions({ layout: 'six-up' }).layout).toBe('one-up');
  });
});

describe('handout content fidelity for print', () => {
  it('keeps table, diagram, math, code and image-alt content in the semantic handout', async () => {
    const workshopHtml = await buildHandoutDocument(workshop, { layout: 'one-up' });
    expect(workshopHtml).toContain('<table>');
    expect(workshopHtml).toMatch(/<svg[^>]*>/);
    expect(workshopHtml).toContain('Math: a^2 + b^2 = c^2');
    expect(workshopHtml).toContain('<pre');
    const imageHtml = await buildHandoutDocument('# Image slide\n\n![Missing remote image alt text](https://example.com/missing.png)', { layout: 'one-up' });
    expect(imageHtml).toContain('alt="Missing remote image alt text"');
    expect(imageHtml).toContain('src="https://example.com/missing.png"');
  });

  it('resolves imported project images to data URLs in the handout', async () => {
    const dataUrl = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciLz4=';
    const html = await buildHandoutDocument(
      '# Imported image\n\n![Imported mark](assets/mark.svg)',
      { layout: 'one-up' },
      new Map([['assets/mark.svg', dataUrl]]),
    );
    expect(html).toContain(`src="${dataUrl}"`);
    expect(html).not.toContain('src="assets/mark.svg"');
  });

  it('retains all visible text for both 16:9 and 4:3 decks without relying on fixed slide geometry', async () => {
    for (const size of ['16:9', '4:3']) {
      const source = `---\nmarp: true\nsize: ${size}\n---\n# Geometry ${size}\n\nA long explanation stays as text in the print-oriented handout.`;
      const html = await buildHandoutDocument(source, { layout: 'one-up' });
      expect(html).toContain(`Geometry ${size}`);
      expect(html).toContain('A long explanation stays as text');
    }
  });
});
