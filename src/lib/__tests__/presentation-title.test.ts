import { describe, expect, it } from 'vitest';
import { presentationDocumentTitle } from '../presentation-title';

describe('presentation browser titles', () => {
  it('uses role, deck and slide without repeating the deck name', () => {
    expect(presentationDocumentTitle('Presenter', 'Accessible workshop', 'Opening slide')).toBe('Presenter — Accessible workshop — Opening slide');
    expect(presentationDocumentTitle('Audience', 'Accessible workshop', 'Accessible workshop')).toBe('Audience — Accessible workshop');
    expect(presentationDocumentTitle('Audience', 'Marp Live', ' marp live ')).toBe('Audience — Marp Live');
  });

  it('falls back gracefully for missing titles', () => {
    expect(presentationDocumentTitle('Presenter', '  ', '')).toBe('Presenter — Untitled deck');
    expect(presentationDocumentTitle('Audience', 'Deck', '  ')).toBe('Audience — Deck');
  });
});
