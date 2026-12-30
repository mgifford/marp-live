---
marp: true
theme: default
size: 16:9
paginate: true
lang: en-CA
title: Marp compatibility project
description: Shared compatibility fixture for Marp Live and the official tools.
style: |
  section { background: #ffffff; color: #17212b; }
  h1, h2, h3 { color: #0b3b6f; }
  a { color: #0b4fa8; text-decoration: underline; }
---

# Marp compatibility project

A native Marp slide with a [compatibility guide](https://example.com/guide) and an
![Accessibility mark: three ascending steps](assets/accessibility-mark.svg) image.

<!-- notes: COMPAT_PRIVATE_NOTES_SENTINEL -->

<!-- resources: [Marpit documentation](https://marpit.marp.app/) -->

---

## Structure and emphasis

- Native list item
- **Bold** and _italic_ emphasis

> Readable quote text.

| Column A | Column B |
| --- | --- |
| Alpha | Beta |

---

### Code and maths

```js
const compatible = true;
```

Inline math $a^2+b^2=c^2$ and display:

$$E = mc^2$$

```mermaid
flowchart LR
  accTitle: Review flow
  accDescr: Draft leads to review and then publication.
  Draft --> Review --> Publish
```

<!-- notes: COMPAT_SECOND_NOTE_SENTINEL -->
<!-- script: COMPAT_PRIVATE_SCRIPT_SENTINEL -->

---

<!-- _class: lead -->
<!-- _backgroundColor: #fff8dc -->

### Closing slide

Final text with a [closing link](https://example.com/closing).

<!-- unlabelled COMPAT_UNLABELLED_SENTINEL -->
