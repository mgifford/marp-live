import { describe, expect, it } from 'vitest';
import {
  DeckMetadataError,
  findFrontMatter,
  parseDeckMetadata,
  parseDeckMetadataFromSource,
  updateDeckMetadata,
} from '../metadata';

describe('deck metadata', () => {
  it('reads known scalar metadata and leaves unknown YAML in the source', () => {
    const source = '---\ntitle: My talk\nlang: en-CA\nsubtitle: A better slide workflow\ndate: 2026-03-22\nlocation: Toronto\nspeakers: Alice; Bob\ndurationMinutes: 20\ncustom:\n  nested: value\n---\n# Heading\n';
    expect(parseDeckMetadataFromSource(source)).toEqual({
      title: 'My talk',
      lang: 'en-CA',
      subtitle: 'A better slide workflow',
      date: '2026-03-22',
      location: 'Toronto',
      speakers: 'Alice; Bob',
      durationMinutes: 20,
    });
    expect(parseDeckMetadata('title: "Quoted title"\nunknown: [1, 2]')).toEqual({ title: 'Quoted title' });
    expect(parseDeckMetadata('not: [valid')).toEqual({});
  });

  it('finds front matter with LF/CRLF and ignores later horizontal rules', () => {
    const lf = '---\nmarp: true\n---\n\n# A\n\n---\n\n# B';
    expect(findFrontMatter(lf)).toMatchObject({ yaml: 'marp: true\n', eol: '\n' });
    const crlf = '\uFEFF---\r\nmarp: true\r\n---\r\n\r\n# A';
    const block = findFrontMatter(crlf);
    expect(block?.eol).toBe('\r\n');
    expect(block?.yaml).toBe('marp: true\r\n');
    expect(block?.start).toBe(1);
    expect(findFrontMatter('# No front matter\n\n---\n')).toBeNull();
  });

  it('updates only requested fields and preserves unknown YAML/comments and CRLF', () => {
    const source = '---\r\n# keep this comment\r\nmarp: true\r\ntitle: Old title\r\nunknown:\r\n  nested: value\r\n---\r\n\r\n# Slide\r\n';
    const result = updateDeckMetadata(source, {
      title: 'New title',
      subtitle: 'A subtitle',
      durationMinutes: '25',
    });
    expect(result.changed).toBe(true);
    expect(result.markdown).toContain('title: New title');
    expect(result.markdown).toContain('subtitle: A subtitle');
    expect(result.markdown).toContain('durationMinutes: 25');
    expect(result.markdown).toContain('# keep this comment');
    expect(result.markdown).toContain('unknown:\r\n  nested: value');
    expect(result.markdown).toContain('\r\n---\r\n');
    expect(result.markdown).toContain('# Slide');
    expect(parseDeckMetadataFromSource(result.markdown)).toMatchObject({
      title: 'New title',
      subtitle: 'A subtitle',
      durationMinutes: 25,
    });

    const removed = updateDeckMetadata(result.markdown, { title: '', subtitle: null });
    expect(removed.changed).toBe(true);
    expect(parseDeckMetadataFromSource(removed.markdown).title).toBeUndefined();
    expect(parseDeckMetadataFromSource(removed.markdown).durationMinutes).toBe(25);
  });

  it('does not rewrite the source when nothing changed', () => {
    const source = '---\ntitle: Same\n---\n# Slide\n';
    expect(updateDeckMetadata(source, { title: 'Same' })).toEqual({ markdown: source, changed: false });
  });

  it('adds front matter to a source without it and preserves a BOM', () => {
    const source = '\uFEFF# Plain deck\n\nText.\n';
    const result = updateDeckMetadata(source, { title: 'Added title', lang: 'fr' });
    expect(result.markdown.startsWith('\uFEFF---\n')).toBe(true);
    expect(result.markdown).toContain('title: Added title');
    expect(result.markdown).toContain('# Plain deck');
  });

  it('does not overwrite non-scalar known fields through the flat form', () => {
    const source = '---\ntitle: [one, two]\nsubtitle: Old\n---\n# Slide\n';
    const result = updateDeckMetadata(source, { title: '', subtitle: 'New' });
    expect(result.markdown).toMatch(/title:\s*\[\s*one,\s*two\s*\]/);
    expect(result.markdown).toContain('subtitle: New');
    expect(() => updateDeckMetadata(source, { title: 'Replace this array' })).toThrow(DeckMetadataError);
  });

  it('validates duration and malformed YAML before changing source', () => {
    const invalid = '---\ntitle: [not closed\n---\n# Slide';
    expect(() => updateDeckMetadata(invalid, { title: 'New' })).toThrow(DeckMetadataError);
    expect(() => updateDeckMetadata('---\ntitle: A\n---\n# Slide', { durationMinutes: '0' })).toThrow(DeckMetadataError);
    expect(() => updateDeckMetadata('---\ntitle: A\n---\n# Slide', { durationMinutes: 'abc' })).toThrow(DeckMetadataError);
  });
});
