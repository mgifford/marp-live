# Presentation accessibility testing

This project has two distinct accessibility surfaces: the editing interface
and the presentation generated from an author's Markdown. Marp Core remains
the source of slide markup, slide boundaries, themes and directives. The
presentation runtime adds controls around that markup, not a second renderer.

## Automated coverage

Run `pnpm exec vitest run` and `pnpm test:browser` against a production build.
The browser suite covers editor names, focus, axe WCAG A/AA checks on the
authoring UI (excluding the sandboxed iframe), narrow layout, forced colors,
Marp/Mermaid rendering, HTML export, slide navigation, theme preservation,
keyboard behavior and focus restoration. Phase 2A workspace checks also cover
the outline, pane tabs, resizable splitter and Help dialog; see
[workspace design and accessibility](workspace-design.md) for its captures,
automated evidence and outstanding manual checks. The tests do not establish
WCAG conformance for the authored slide content.

## Manual verification

Test both the fullscreen editor preview and standalone exported HTML
with a short deck containing headings, a link, image alt text, a code fence
and a Mermaid diagram with a meaningful accessible title and description.

| Check | Expected behavior |
| --- | --- |
| Keyboard only | Tab reaches named controls; Enter/Space activate buttons; arrows and Home/End navigate on the slide canvas; existing keyboard interaction on links/buttons is not overridden. |
| Screen reader (NVDA/Firefox or Chrome; VoiceOver/Safari) | Slide position is announced after navigation; inactive slides are not exposed; slide headings and content are readable in a logical order; exit returns focus to the launcher. |
| Forced colors and high contrast | Presentation controls remain legible and identifiable; the focus indicator is visible; authored slide colors and diagrams require separate review. |
| Narrow viewport and zoom | Controls wrap without horizontal page scrolling; slide content remains within the intended canvas. |
| Native fullscreen unavailable | Editor reports the failure; exported HTML still has an in-page presentation mode. |
| Reduced motion | The navigation does not introduce animation or smooth scrolling. |
| Theme switching | The current preview document and slide design are preserved when the editor switches themes. |

Record browser/version, operating system, assistive technology/version, deck,
expected result, actual result and any reproducible issue. Manual screen reader
and real browser/device checks are still required; emulated preferences and axe
are not substitutes for these checks.

## Author responsibilities

Provide descriptive slide headings, meaningful image alternatives and link
text, sufficient contrast, appropriate reading order and accessible alternatives
to diagrams. Marp's fixed slide geometry may limit readability at high zoom.
Do not claim accessible HTML export just because the editor passes axe. An
accessible alternate document format is appropriate when a slide deck cannot
convey its content accessibly.
