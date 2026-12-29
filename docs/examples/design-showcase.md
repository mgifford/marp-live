---
marp: true
theme: gaia
lang: en
title: Native Marp design showcase
paginate: true
style: |
  section {
    background: #f7f3ec;
    color: #16212c;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
    padding: 64px 76px;
  }
  h1, h2 { color: #004e64; }
  h2 { border-bottom: 3px solid #0b7285; padding-bottom: 0.18em; }
  a { color: #005f73; text-decoration: underline; }
  code { background: #e6eceb; color: #1d2b2b; }
  blockquote { border-left: 6px solid #0b7285; margin-left: 0; padding-left: 1.2rem; }
  table { border-collapse: collapse; }
  th, td { border: 1px solid #5b6f77; padding: 0.3em 0.75em; }
  section.invert { background: #003f4f; color: #f7fbff; }
  section.invert h2 { color: #f7fbff; border-color: #8ad4df; }
  section.invert a { color: #bde9ee; }
---

<!-- _class: lead -->

# Native Marp, with character

A design example using a built-in theme plus a small scoped style block.

---

## A calm, solid palette

- Solid backgrounds keep contrast predictable.
- One accent colour guides the eye.
- Readable structure matters more than decoration.

> Good slides leave room for the message.

Read the [Marp theme guide](https://marpit.marp.app/theme-css) for the supported styling model.

---

## Native elements, styled together

| Element | Treatment |
| --- | --- |
| Headings | Deep teal with a clear rule |
| Links | Underlined, high-contrast blue |
| Code | Soft neutral background |

```css
section { background: #f7f3ec; color: #16212c; }
```

<!-- notes:
The palette is local author CSS. Check its contrast and reading order in the actual presentation setting; automated samples cannot judge every display.
-->

---

<!-- _class: invert -->

## A strong closing slide

Use contrast deliberately, keep the closing point short, and return the focus to your audience.
