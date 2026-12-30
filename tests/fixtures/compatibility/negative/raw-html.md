---
marp: true
theme: default
lang: en
title: Raw HTML negative fixture
---

# Raw HTML stays text

<script>window.__compatAttack = true</script>
<img src="x" onerror="window.__compatAttack = true">

The text above must remain inert in both renderers.
