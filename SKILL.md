---
name: marp-live-slides
description: Create accessible, sustainable, visually polished Marp (Markdown Presentation Ecosystem) slide decks using semantic HTML, inline theme-adaptive SVGs, CSS variables, and clean typography.
---

# Marp Live Slides Skill

Use this skill to generate Marp presentation decks that balance visual polish with strict digital accessibility (WCAG 2.2 AA+) and low-carbon web sustainability (W3C Web Sustainability Guidelines).

## Core Principles

1. **Composition Over Clutter**
   - One core idea per slide. Aim for 30–60 words max per content slide; move dense notes into `<!-- HTML speaker notes -->`.
   - Vary slide layouts (title, split comparison, stat cards, SVG chart, quote/callout, checklist) instead of repeating bullet lists.
   - Maintain generous whitespace and clear visual rhythm.

2. **Accessibility First (`ACCESSIBILITY.md`)**
   - **Semantic Heading Hierarchy:** Use a single `<h1>` (`#`) per slide for the slide title, followed by logical heading levels (`<h2>`, `<h3>`). Never skip levels purely for font size—use CSS classes instead.
   - **Color Contrast:** Maintain at least **4.5:1** contrast for normal text and **3:1** for large text (18pt+ / 24px+) and UI components/graphical objects.
   - **Do Not Rely on Color Alone:** Pair status dots, charts, and trend indicators with explicit text labels, patterns, or icons.
   - **Accessible Inline SVGs:** Every informative inline `<svg>` must include `role="img"`, a unique `aria-labelledby`, and embedded `<title>` and `<desc>` elements. Purely decorative SVGs must use `aria-hidden="true"`.
   - **Images:** Always provide concise, descriptive `alt` text explaining the meaning of the image. Use `alt=""` for decorative background images.
   - **Theme-Adaptive Styling:** Use CSS custom properties (`var(--bg)`, `var(--text)`, `var(--accent)`, `var(--muted)`) and `currentColor` so slides adapt cleanly to light mode, dark mode, and `prefers-color-scheme` / forced-colors preferences.
   - **Typography & Readability:** Use a minimum body font size of `20px`–`24px` on a `1280×720` (16:9) canvas, `line-height: 1.4+`, and left-aligned body copy.

3. **Digital Sustainability**
   - Prefer **inline SVG** and **CSS** over heavy raster images or external chart libraries.
   - Optimize any embedded SVG paths (remove redundant metadata/comments, limit decimal precision).
   - Use **system fonts** or locally hosted subsetted fonts when possible; avoid unnecessary third-party font/CDN requests.
   - Keep animations subtle and respect `@media (prefers-reduced-motion: reduce)`.

## Marp Frontmatter Template

```yaml
---
marp: true
theme: default
paginate: true
size: 16:9
lang: en
title: Presentation Title
description: Concise summary of the deck for HTML metadata.
---
```

*Always specify `lang:` in frontmatter and ensure HTML output includes a descriptive `<title>`.*

## Theme-Adaptive Design System

Define CSS custom properties inside a `<style>` block (or custom theme CSS file) rather than hardcoding hex colors:

```css
<style>
  section {
    --bg: #ffffff;
    --surface: #f4f6f8;
    --text: #111827;
    --muted: #4b5563;
    --accent: #0f4c81;
    --border: #d1d5db;
    background: var(--bg);
    color: var(--text);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    line-height: 1.45;
  }

  @media (prefers-color-scheme: dark) {
    section {
      --bg: #0f172a;
      --surface: #1e293b;
      --text: #f8fafc;
      --muted: #cbd5e1;
      --accent: #38bdf8;
      --border: #334155;
    }
  }

  .grid-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1.5rem;
  }

  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 1.25rem;
  }

  @media (prefers-reduced-motion: reduce) {
    * {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
```

## Component Patterns

### Metric Card Grid
```html
<div class="grid-2">
  <div class="card">
    <p class="stat-label" style="color: var(--muted); margin: 0;">WCAG Pass Rate</p>
    <p class="stat-value" style="font-size: 2.5rem; font-weight: 700; margin: 0.25rem 0; color: var(--accent);">98.4%</p>
    <p style="margin: 0; font-size: 0.9rem;">+4.2% vs. prior quarter</p>
  </div>
</div>
```

### Accessible Inline SVG Icon / Chart
```html
<svg role="img" aria-labelledby="chart-title chart-desc" viewBox="0 0 320 120" width="100%" height="120">
  <title id="chart-title">Audit score progression</title>
  <desc id="chart-desc">Bar chart showing scores rising from 72% in Q1 to 94% in Q3.</desc>
  <!-- Use currentColor or var(--accent) so colors adapt to light/dark themes -->
  <rect x="20" y="48" width="60" height="52" fill="var(--muted)" rx="4" />
  <rect x="120" y="30" width="60" height="70" fill="var(--accent)" rx="4" />
  <rect x="220" y="16" width="60" height="84" fill="var(--accent)" rx="4" />
  <text x="50" y="116" text-anchor="middle" fill="currentColor" font-size="12">Q1 (72%)</text>
  <text x="150" y="116" text-anchor="middle" fill="currentColor" font-size="12">Q2 (85%)</text>
  <text x="250" y="116" text-anchor="middle" fill="currentColor" font-size="12">Q3 (94%)</text>
</svg>
```

## Export Commands

- **HTML (preserves accessibility tree & responsiveness):**
  `npx @marp-team/marp-cli slides.md --html --allow-local-files`
- **PDF (for static distribution):**
  `npx @marp-team/marp-cli slides.md --pdf --allow-local-files`
- **PPTX:**
  `npx @marp-team/marp-cli slides.md --pptx --allow-local-files`

## Quality Checklist Before Finishing
- [ ] Frontmatter includes `marp: true`, `lang`, and `title`.
- [ ] Single semantic `#` (`<h1>`) per slide with no skipped heading levels.
- [ ] All foreground/background pairs meet WCAG contrast (4.5:1 text / 3:1 UI & large text).
- [ ] Every informative `<svg>` has `role="img"`, `<title>`, and `<desc>`; decorative SVGs have `aria-hidden="true"`.
- [ ] Colors use CSS variables (`var(--...)`) or `currentColor` for automatic light/dark mode support.
- [ ] Detailed speaker notes are placed in `<!-- ... -->` comments rather than crammed onto the slide.
