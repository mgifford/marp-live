import { describe, expect, it } from 'vitest';
import { DeckDesignError, diffDeckDesign, readDeckDesign, updateDeckDesign } from '../design';

describe('deck design settings', () => {
  it('reads missing directives as the Marp default without inventing front matter', () => {
    expect(readDeckDesign('# Deck')).toEqual({ theme: 'default', size: '', pagination: 'inherit' });
    expect(readDeckDesign('---\nmarp: true\ntheme: gaia\nsize: 4:3\npaginate: true\n---\n# Deck')).toEqual({
      theme: 'gaia', size: '4:3', pagination: 'on',
    });
    expect(readDeckDesign('---\npaginate: false\n---\n# Deck').pagination).toBe('off');
  });

  it('updates only selected directives and preserves comments, unknown keys and body text', () => {
    const source = '---\n# keep this comment\nmarp: true\ntheme: default\ncustomThing: keep\nsize: 4:3\n---\n\n# Body\r\n\r\nText';
    const u = diffDeckDesign(readDeckDesign(source), { theme: 'gaia', size: '', pagination: 'on' });
    expect(u).toEqual({ theme: 'gaia', size: '', pagination: 'on' });
    const result = updateDeckDesign(source, u!);
    expect(result.changed).toBe(true);
    expect(result.markdown).toContain('# keep this comment');
    expect(result.markdown).toContain('customThing: keep');
    expect(result.markdown).toContain('theme: gaia');
    expect(result.markdown).not.toContain('size:');
    expect(result.markdown).toContain('paginate: true');
    expect(result.markdown.endsWith('\n\n# Body\r\n\r\nText')).toBe(true);
    expect(diffDeckDesign(readDeckDesign(result.markdown), { theme: 'gaia', size: '', pagination: 'on' })).toBeNull();
  });

  it('adds a front matter block to a plain deck when a directive is explicitly chosen', () => {
    const result = updateDeckDesign('# Plain deck\n\nBody', { theme: 'uncover', pagination: 'on' });
    expect(result.markdown).toBe('---\ntheme: uncover\npaginate: true\n---\n\n# Plain deck\n\nBody');
    expect(readDeckDesign(result.markdown)).toEqual({ theme: 'uncover', size: '', pagination: 'on' });
  });

  it('rejects malformed or non-scalar design fields without changing source', () => {
    expect(() => readDeckDesign('---\ntheme: [default\n---\n# Deck')).toThrow(DeckDesignError);
    expect(() => updateDeckDesign('---\ntheme: [default\n---\n# Deck', { theme: 'gaia' })).toThrow(DeckDesignError);
    expect(() => updateDeckDesign('---\ntheme: [gaia]\n---\n# Deck', { theme: 'gaia' })).toThrow(/theme field is not a simple text value/);
  });
});
