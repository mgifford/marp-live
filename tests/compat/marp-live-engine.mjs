import { Marp } from '@marp-team/marp-core';
import mathjax from '@marp-team/marp-core/plugins/mathjax';
import shiki from '@marp-team/marp-core/plugins/shiki';

/**
 * Functional Marp CLI engine that matches Marp Live's curated Core v5 plugins:
 * MathJax on every render and Shiki for code. Mermaid intentionally remains
 * source in the CLI comparison because Marp Live's browser adapter owns it.
 */
export default (options = {}) => {
  const marp = new Marp({
    ...options,
    html: false,
    script: false,
    emoji: { shortcode: true, unicode: true },
  });
  marp.use(mathjax());
  marp.use(shiki());
  return marp;
};
