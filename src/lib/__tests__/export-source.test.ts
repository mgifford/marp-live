import fixture from '../../../tests/fixtures/export-privacy.md?raw';
import { describe, expect, it } from 'vitest';
import { renderAudienceMarp, renderDeck } from '../marp';
import { projectAudienceMarkdown } from '../export-source';

describe('audience-only export privacy boundary', () => {
  it('removes block, inline and unlabelled speaker comments from the public source projection', async () => {
    const rendered = await renderDeck(fixture);
    const projected = rendered.audienceMarkdown;
    for (const secret of ['PRIVATE_NOTES_SENTINEL', 'PRIVATE_INLINE_NOTES_SENTINEL', 'PRIVATE_RESOURCES_SENTINEL', 'PRIVATE_SCRIPT_SENTINEL', 'PRIVATE_UNLABELLED_SENTINEL', 'PRIVATE_END_NOTE_SENTINEL']) {
      expect(projected).not.toContain(secret);
    }
    expect(projected).toContain('Visible first slide content.');
    expect(projected).toContain('around an inline speaker comment.');
    expect(projected).toContain('<!-- _class: lead -->');
    expect(projected).toContain('<!-- _backgroundColor: #fff8dc -->');
    expect(projected).toContain('<!-- fit -->');
    expect(projected).toContain('PUBLIC_CODE_SENTINEL');
  });

  it('renders public HTML without any speaker-only sentinel while retaining directives and visible content', async () => {
    const html = await renderAudienceMarp(fixture);
    for (const secret of ['PRIVATE_NOTES_SENTINEL', 'PRIVATE_INLINE_NOTES_SENTINEL', 'PRIVATE_RESOURCES_SENTINEL', 'PRIVATE_SCRIPT_SENTINEL', 'PRIVATE_UNLABELLED_SENTINEL', 'PRIVATE_END_NOTE_SENTINEL']) {
      expect(html).not.toContain(secret);
    }
    expect(html).toContain('Visible first slide content.');
    expect(html).toContain('Second visible slide');
    expect(html.replace(/<[^>]+>/g, '')).toContain('PUBLIC_CODE_SENTINEL');
    expect(html).toMatch(/class="[^"]*lead/);
    expect(html).toMatch(/background-color:\s*#fff8dc/i);
  });

  it('leaves the exact source and normal render path untouched', async () => {
    const rendered = await renderDeck(fixture);
    expect(fixture).toContain('PRIVATE_NOTES_SENTINEL');
    expect(rendered.audienceMarkdown).not.toBe(fixture);
    expect(rendered.deck.slides[0].notes.join(' ')).toContain('PRIVATE_NOTES_SENTINEL');
  });

  it('is a no-op without a token stream and keeps code-fence comments verbatim', async () => {
    expect(projectAudienceMarkdown(fixture, [])).toBe(fixture);
    const rendered = await renderDeck(fixture);
    expect(rendered.audienceMarkdown).toContain('<!-- notes: PUBLIC_CODE_SENTINEL is example code, not speaker content -->');
  });
});
