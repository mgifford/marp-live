import { describe, expect, it } from 'vitest';
import { exportFileName, safeExportStem } from '../export-names';

describe('safe export filenames', () => {
  it('uses a title and optional date without path or reserved characters', () => {
    expect(safeExportStem('A useful talk', '2026-03-22')).toBe('a-useful-talk-2026-03-22');
    expect(exportFileName('A useful talk', '', 'md')).toBe('a-useful-talk.md');
    expect(safeExportStem('  Café 日本語 🚀  ', '  Spring 2026 ')).toBe('café-日本語-spring-2026');
  });

  it('neutralizes path traversal, control characters and Windows reserved names', () => {
    expect(safeExportStem('../../Secret\\Pass?name')).toBe('secret-pass-name');
    expect(exportFileName('CON', '', 'html')).toBe('deck-con.html');
    expect(safeExportStem('LPT1', '')).toBe('deck-lpt1');
    expect(safeExportStem('Dots... and   spaces', '')).toBe('dots-and-spaces');
    expect(safeExportStem('\u0000\u0001', '')).toBe('untitled-deck');
  });

  it('bounds very long titles and tolerates a dirty extension', () => {
    const long = safeExportStem('word '.repeat(100));
    expect(Array.from(long).length).toBeLessThanOrEqual(80);
    expect(long.endsWith('-')).toBe(false);
    expect(exportFileName('Deck', '', '.MD')).toBe('deck.md');
    expect(exportFileName('Deck', '', '../')).toBe('deck.txt');
    expect(exportFileName('Talk', '2026-03-22', 'html', 'handout')).toBe('talk-2026-03-22-handout.html');
  });
});
