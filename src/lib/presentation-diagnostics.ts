/**
 * Editor-preview-only DOM diagnostics. This script is appended to the
 * presentation runtime only when Preview opts in; public, presenter and
 * export renders never load or emit it.
 */
export const PRESENTATION_DIAGNOSTICS_SCRIPT = `
  (function() {
    if (window.parent === window) return;

    const svgs = Array.from(document.querySelectorAll('.marpit > svg'));

    function contentSection(svg) {
      const sections = Array.from(svg.querySelectorAll('foreignObject > section'));
      return sections.find(section => {
        const mode = section.getAttribute('data-marpit-advanced-background');
        return mode !== 'background' && mode !== 'pseudo';
      }) || sections[0];
    }

    function measureSlideGeometry(svg, index) {
      const section = contentSection(svg);
      if (!section) return null;
      const rect = section.getBoundingClientRect();
      let minLeft = Infinity, minTop = Infinity, maxRight = -Infinity, maxBottom = -Infinity;
      const include = box => {
        if (!box || !box.width || !box.height) return;
        minLeft = Math.min(minLeft, box.left);
        minTop = Math.min(minTop, box.top);
        maxRight = Math.max(maxRight, box.right);
        maxBottom = Math.max(maxBottom, box.bottom);
      };
      for (const child of Array.from(section.children)) {
        const style = getComputedStyle(child);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        include(child.getBoundingClientRect());
      }
      const range = document.createRange();
      for (const node of Array.from(section.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && (node.textContent || '').trim()) {
          range.selectNodeContents(node);
          include(range.getBoundingClientRect());
        }
      }
      const width = rect.width || 1;
      const height = rect.height || 1;
      const clampRatio = value => Math.max(0, Math.min(2, value));
      return {
        slideIndex: index,
        scrollWidth: section.scrollWidth,
        scrollHeight: section.scrollHeight,
        clientWidth: section.clientWidth,
        clientHeight: section.clientHeight,
        contentBottomRatio: Number.isFinite(maxBottom) ? clampRatio((maxBottom - rect.top) / height) : 0,
        contentRightRatio: Number.isFinite(maxRight) ? clampRatio((maxRight - rect.left) / width) : 0,
        contentHeightRatio: Number.isFinite(maxBottom) ? clampRatio((maxBottom - minTop) / height) : 0,
      };
    }

    function measureAllSlides() {
      const preview = document.body.classList.contains('preview-mode');
      const presenting = document.body.classList.contains('presentation-mode');
      if (preview) document.body.classList.remove('preview-mode');
      if (presenting) document.body.classList.remove('presentation-mode');
      let measurements;
      try {
        measurements = svgs.map((svg, index) => measureSlideGeometry(svg, index)).filter(Boolean);
      } finally {
        if (preview) document.body.classList.add('preview-mode');
        if (presenting) document.body.classList.add('presentation-mode');
      }
      return measurements;
    }

    function parseComputedColor(value) {
      if (!value.startsWith('rgb')) return null;
      const open = value.indexOf('('), close = value.lastIndexOf(')');
      if (open < 0 || close < open) return null;
      const parts = value.slice(open + 1, close).split(',').map(part => parseFloat(part));
      if (parts.length < 3 || parts.some(part => !Number.isFinite(part))) return null;
      return [parts[0], parts[1], parts[2], parts.length >= 4 ? parts[3] : 1];
    }

    function contrastLuminance(rgb) {
      const channel = value => {
        const n = Math.max(0, Math.min(255, value)) / 255;
        return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
    }

    function contrastRatio(foreground, background) {
      const a = contrastLuminance(foreground), b = contrastLuminance(background);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }

    function backgroundFor(element, section) {
      let color = null;
      let uncertain = '';
      let node = element;
      while (node && section.contains(node)) {
        const style = getComputedStyle(node);
        if (style.backgroundImage && style.backgroundImage !== 'none') uncertain = uncertain || 'a gradient or background image';
        if (Number(style.opacity) < 1) uncertain = uncertain || 'a translucent element';
        for (const pseudo of ['::before', '::after']) {
          const pseudoStyle = getComputedStyle(node, pseudo);
          if (pseudoStyle.content && pseudoStyle.content !== 'none' && pseudoStyle.content !== 'normal') {
            if (pseudoStyle.backgroundImage && pseudoStyle.backgroundImage !== 'none') uncertain = uncertain || 'a decorative pseudo-element background';
            if (Number(pseudoStyle.opacity) < 1) uncertain = uncertain || 'a translucent pseudo-element';
          }
        }
        if (!color) {
          const bg = parseComputedColor(style.backgroundColor);
          if (bg && bg[3] > 0) {
            if (bg[3] < 0.999) uncertain = uncertain || 'a semi-transparent background colour';
            else color = bg;
          }
        }
        if (node === section) break;
        node = node.parentElement;
      }
      if (!color) return { color: null, uncertain: uncertain || 'no solid background colour was found' };
      return { color, uncertain };
    }

    function measureSlideContrast(svg, index) {
      const result = { slideIndex: index, sampled: 0, lowCount: 0, uncertainCount: 0, low: [], uncertain: [] };
      const section = contentSection(svg);
      if (!section) return result;
      const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
      const outerSvg = section.closest('svg');
      let node;
      while ((node = walker.nextNode())) {
        const text = (node.nodeValue || '').replace(/\\s+/g, ' ').trim();
        if (text.length < 2) continue;
        const element = node.parentElement;
        if (!element || element.closest('script, style, .MathJax')) continue;
        const nestedSvg = element.closest('svg');
        if (nestedSvg && nestedSvg !== outerSvg) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if (!range.getClientRects().length) continue;
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        result.sampled += 1;
        const foreground = parseComputedColor(style.color);
        const background = backgroundFor(element, section);
        if (!foreground || !background.color || background.uncertain) {
          result.uncertainCount += 1;
          if (result.uncertain.length < 4) {
            result.uncertain.push({
              text: text.slice(0, 70),
              reason: background.uncertain || 'an unsupported computed colour syntax',
            });
          }
          continue;
        }
        const ratio = contrastRatio(foreground, background.color);
        const fontSize = parseFloat(style.fontSize);
        const weight = parseInt(style.fontWeight, 10) || 400;
        const largeText = fontSize >= 24 || (fontSize >= 18.66 && weight >= 700);
        const threshold = largeText ? 3 : 4.5;
        if (ratio < threshold - 0.005) {
          result.lowCount += 1;
          if (result.low.length < 4) {
            result.low.push({ text: text.slice(0, 70), ratio: Math.round(ratio * 100) / 100, threshold, largeText });
          }
        }
      }
      return result;
    }

    function measureAllContrast() {
      const preview = document.body.classList.contains('preview-mode');
      const presenting = document.body.classList.contains('presentation-mode');
      if (preview) document.body.classList.remove('preview-mode');
      if (presenting) document.body.classList.remove('presentation-mode');
      let measurements;
      try {
        measurements = svgs.map((svg, index) => measureSlideContrast(svg, index));
      } finally {
        if (preview) document.body.classList.add('preview-mode');
        if (presenting) document.body.classList.add('presentation-mode');
      }
      return measurements;
    }

    window.addEventListener('message', (e) => {
      if (e.source !== window.parent) return;
      if (e.data?.type === 'request-layout-report') {
        const requestId = Number(e.data.requestId);
        if (!Number.isFinite(requestId)) return;
        window.parent.postMessage({ type: 'layout-report', requestId, measurements: measureAllSlides() }, '*');
      } else if (e.data?.type === 'request-contrast-report') {
        const requestId = Number(e.data.requestId);
        if (!Number.isFinite(requestId)) return;
        window.parent.postMessage({ type: 'contrast-report', requestId, slides: measureAllContrast() }, '*');
      }
    });
  })();
`;
