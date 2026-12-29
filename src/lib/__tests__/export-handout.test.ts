import privacyFixture from '../../../tests/fixtures/export-privacy.md?raw';
import { describe, expect, it } from 'vitest';
import { buildHandoutDocument, buildSpeakerNotesMarkdown } from '../export-handout';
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
