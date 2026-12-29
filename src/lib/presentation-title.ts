export type PresentationDocumentRole = 'Audience' | 'Presenter' | 'Handout' | 'Notes';

/**
 * Keep the browser tab concise: role — deck — slide, omitting a duplicate
 * slide/deck token (the common first-slide case).
 */
export function presentationDocumentTitle(
  role: PresentationDocumentRole,
  deckTitle: string,
  slideTitle = '',
): string {
  const deck = deckTitle.trim() || 'Untitled deck';
  const slide = slideTitle.trim();
  const parts = [role, deck];
  if (slide && slide.toLocaleLowerCase() !== deck.toLocaleLowerCase()) parts.push(slide);
  return parts.join(' — ');
}
