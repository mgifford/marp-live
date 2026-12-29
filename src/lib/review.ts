import { parseDocument } from 'yaml';
import { findFrontMatter } from './metadata';
import type { DeckHeading, DeckOutline, DeckToken } from './deck';

export type ReviewRuleId =
  | 'front-matter'
  | 'document-language'
  | 'image-alt'
  | 'heading-level'
  | 'link-text';

export type ReviewSeverity = 'error' | 'warning';
export type ReviewBasis = 'detected' | 'heuristic';

export interface ReviewFinding {
  /** Stable while this source location and context remain the same. */
  id: string;
  rule: ReviewRuleId;
  severity: ReviewSeverity;
  basis: ReviewBasis;
  /** null means deck-wide rather than a single slide. */
  slideIndex: number | null;
  /** Zero-based Marp source line, matching outline navigation. */
  line: number;
  title: string;
  why: string;
  suggestion: string;
}

export interface ReviewReport {
  findings: ReviewFinding[];
}

export interface ReviewCounts {
  total: number;
  errors: number;
  warnings: number;
  heuristics: number;
  bySlide: { slideIndex: number | null; count: number }[];
}

/** An author can explicitly mark a purely decorative image in its alt text. */
export function isExplicitlyDecorativeAlt(alt: string): boolean {
  return /^decorative(?:\s*:\s*\S.*)?$/i.test(alt.trim());
}

const GENERIC_LINK_TEXT = new Set([
  'click', 'click here', 'here', 'link', 'this link', 'this', 'that link',
  'read more', 'more', 'learn more', 'find out more', 'see more', 'more info',
  'more information', 'details', 'info', 'information', 'website', 'web site',
  'this page', 'this website', 'download', 'download here', 'continue', 'go',
]);

function normalizeLinkText(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,:;!?'"()[\]{}–—-]+|[\s.,:;!?'"()[\]{}–—-]+$/g, '')
    .trim();
}

function attr(token: DeckToken, name: string): string {
  return token.attrs?.find(([key]) => key === name)?.[1] ?? '';
}

function childText(children: DeckToken[] | undefined): string {
  if (!children?.length) return '';
  return children.map(child => {
    if (child.type === 'image') return attr(child, 'alt') || child.content || '';
    if (child.type === 'softbreak' || child.type === 'hardbreak') return ' ';
    if (child.children?.length) return childText(child.children);
    if (child.type === 'text' || child.type === 'code_inline') return child.content ?? '';
    return '';
  }).join('');
}

function short(value: string, max = 90): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
}

function lineAtOffset(source: string, offset: number): number {
  return source.slice(0, Math.max(0, offset)).split(/\r\n|\r|\n/).length - 1;
}

function frontMatterLine(source: string, key: string): number {
  const block = findFrontMatter(source);
  if (!block) return 0;
  const base = lineAtOffset(source, block.start);
  const yamlLines = block.yaml.split(/\r\n|\r|\n/);
  const index = yamlLines.findIndex(line => new RegExp(`^\\s*${key}\\s*:`).test(line));
  return index >= 0 ? base + 1 + index : base;
}

function findingHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Deterministic review findings derived from Marp's slide tokens and metadata.
 * This does not re-parse slide Markdown and does not edit source.
 *
 * `detected` means the pattern is certain (missing language, absent alt text,
 * invalid YAML). `heuristic` means the author must judge intent (e.g. a heading
 * level jump or generically named link). None of these is a WCAG pass/fail.
 */
export function reviewDeck(
  markdown: string,
  slideTokens: DeckToken[][],
  deck: DeckOutline,
): ReviewReport {
  const findings: Omit<ReviewFinding, 'id'>[] = [];
  const contexts: string[] = [];

  function add(
    rule: ReviewRuleId,
    options: {
      severity: ReviewSeverity;
      basis: ReviewBasis;
      slideIndex: number | null;
      line: number;
      title: string;
      why: string;
      suggestion: string;
      context: string;
    },
  ): void {
    findings.push({
      rule,
      severity: options.severity,
      basis: options.basis,
      slideIndex: options.slideIndex,
      line: Math.max(0, options.line),
      title: options.title,
      why: options.why,
      suggestion: options.suggestion,
    });
    contexts.push(options.context);
  }

  const frontMatter = findFrontMatter(markdown);
  let yamlDocument: ReturnType<typeof parseDocument> | null = null;
  let yamlErrorLine = frontMatter ? lineAtOffset(markdown, frontMatter.start) : 0;
  if (frontMatter) {
    try {
      yamlDocument = parseDocument(frontMatter.yaml, { prettyErrors: false });
      if (yamlDocument.errors.length > 0) {
        const first = yamlDocument.errors[0] as { linePos?: { line: number }[]; message?: string };
        yamlErrorLine = frontMatter ? lineAtOffset(markdown, frontMatter.start) + (first.linePos?.[0]?.line ?? 1) : 0;
        add('front-matter', {
          severity: 'error',
          basis: 'detected',
          slideIndex: null,
          line: yamlErrorLine,
          title: 'Front matter is not valid YAML',
          why: 'Marp and Marp Live cannot reliably read deck metadata such as lang, theme or paginate while the front matter is malformed.',
          suggestion: 'Fix the YAML syntax in the front matter, then re-render the review.',
          context: `yaml-error:${first.message ?? ''}`,
        });
        yamlDocument = null;
      }
    } catch {
      add('front-matter', {
        severity: 'error',
        basis: 'detected',
        slideIndex: null,
        line: yamlErrorLine,
        title: 'Front matter is not valid YAML',
        why: 'Marp and Marp Live cannot reliably read deck metadata while the front matter is malformed.',
        suggestion: 'Fix the YAML syntax in the front matter, then re-render the review.',
        context: 'yaml-error:parse',
      });
      yamlDocument = null;
    }
  }

  if (yamlDocument) {
    const rawLang = yamlDocument.get('lang');
    const line = frontMatterLine(markdown, 'lang');
    if (rawLang === undefined || rawLang === null || (typeof rawLang === 'string' && rawLang.trim() === '')) {
      add('document-language', {
        severity: 'warning',
        basis: 'detected',
        slideIndex: null,
        line,
        title: 'Document language is not set',
        why: 'Assistive technologies and exported text need a language to choose pronunciation rules. Without lang, exports fall back to a guess rather than the deck’s real language.',
        suggestion: 'Set a BCP 47 language tag in Deck settings or front matter, for example lang: en-CA.',
        context: 'lang:missing',
      });
    } else if (typeof rawLang !== 'string') {
      add('document-language', {
        severity: 'error',
        basis: 'detected',
        slideIndex: null,
        line,
        title: 'Document language is not a valid text tag',
        why: 'A lang value must be a BCP 47 language tag such as en, fr-CA or pt-BR; a list or mapping cannot tell assistive technologies the page language.',
        suggestion: 'Replace lang with one text language tag, for example lang: en-CA.',
        context: 'lang:non-string',
      });
    } else {
      try {
        Intl.getCanonicalLocales(rawLang.trim());
      } catch {
        add('document-language', {
          severity: 'error',
          basis: 'detected',
          slideIndex: null,
          line,
          title: `Document language “${short(rawLang)}” is not a BCP 47 tag`,
          why: 'An invalid language tag prevents assistive technologies and exports from reliably identifying the deck language.',
          suggestion: 'Use a valid BCP 47 tag, for example en-CA, fr or pt-BR.',
          context: `lang:${rawLang}`,
        });
      }
    }
  } else if (!frontMatter) {
    add('document-language', {
      severity: 'warning',
      basis: 'detected',
      slideIndex: null,
      line: 0,
      title: 'Document language is not set',
      why: 'Assistive technologies and exported text need a language to choose pronunciation rules. Without lang, exports fall back to a guess rather than the deck’s real language.',
      suggestion: 'Set a BCP 47 language tag in Deck settings or front matter, for example lang: en-CA.',
      context: 'lang:missing',
    });
  }

  for (let slideIndex = 0; slideIndex < slideTokens.length; slideIndex += 1) {
    const tokens = slideTokens[slideIndex] ?? [];
    const slide = deck.slides[slideIndex];

    let previousHeading: DeckHeading | null = null;
    for (const heading of slide?.headings ?? []) {
      if (previousHeading && heading.level > previousHeading.level + 1) {
        add('heading-level', {
          severity: 'warning',
          basis: 'heuristic',
          slideIndex,
          line: heading.line,
          title: `Heading jumps from H${previousHeading.level} to H${heading.level}`,
          why: `“${short(heading.text)}” follows “${short(previousHeading.text)}” two or more heading levels deeper. Screen-reader heading navigation and the document outline may feel like a level was skipped; this can also be intentional.`,
          suggestion: `Use an intermediate heading level, or make this an H${previousHeading.level + 1} heading if it is subordinate to “${short(previousHeading.text, 50)}”.`,
          context: `heading:${previousHeading.level}:${previousHeading.text}>${heading.level}:${heading.text}`,
        });
      }
      previousHeading = heading;
    }

    for (const token of tokens) {
      if (token.type !== 'inline' || !token.children) continue;
      const line = token.map?.[0] ?? slide?.startLine ?? 0;
      for (let index = 0; index < token.children.length; index += 1) {
        const child = token.children[index];
        if (child.type === 'image') {
          const alt = attr(child, 'alt');
          if (isExplicitlyDecorativeAlt(alt)) continue;
          if (!alt.trim()) {
            const src = attr(child, 'src');
            add('image-alt', {
              severity: 'warning',
              basis: 'detected',
              slideIndex,
              line,
              title: 'Image has no text alternative',
              why: `The image${src ? ` at “${short(src, 70)}”` : ''} has no alt text. Assistive technology cannot tell whether it is informative or decorative; alt text presence alone would not prove it is useful.`,
              suggestion: 'Add alt text that explains what the image contributes. If it is purely decorative, write ![decorative](…) (or ![decorative: reason](…)).',
              context: `image:${src}:`,
            });
          }
          continue;
        }
        if (child.type !== 'link_open') continue;
        let text = '';
        let cursor = index + 1;
        for (; cursor < token.children.length; cursor += 1) {
          if (token.children[cursor].type === 'link_close') break;
          text += childText([token.children[cursor]]);
        }
        const normalized = normalizeLinkText(text);
        const href = attr(child, 'href');
        if (!normalized) {
          add('link-text', {
            severity: 'error',
            basis: 'detected',
            slideIndex,
            line,
            title: 'Link has no text alternative',
            why: `A link to “${short(href, 70)}” has no readable name, so a screen-reader user cannot tell what it does.`,
            suggestion: 'Add readable link text that names the destination or action.',
            context: `link:${href}:empty`,
          });
        } else if (GENERIC_LINK_TEXT.has(normalized)) {
          add('link-text', {
            severity: 'warning',
            basis: 'heuristic',
            slideIndex,
            line,
            title: `Link text “${short(text.trim(), 50)}” is generic`,
            why: 'Link text is often read out of context by screen-reader users browsing a list of links. A generic phrase does not identify the destination or action.',
            suggestion: `Name the destination or action, for example “${short(href ? 'Read the ' + href.replace(/^https?:\/\//, '').replace(/\/$/, '') : 'Read the accessibility guide', 65)}” or the page title.`,
            context: `link:${href}:${normalized}`,
          });
        }
        index = cursor;
      }
    }
  }

  const usedIds = new Map<string, number>();
  const finalFindings: ReviewFinding[] = findings.map((finding, index) => {
    const base = `${finding.rule}-${finding.slideIndex ?? 'deck'}-${finding.line}-${findingHash(contexts[index] ?? '')}`;
    const count = usedIds.get(base) ?? 0;
    usedIds.set(base, count + 1);
    return { ...finding, id: count === 0 ? base : `${base}-${count + 1}` };
  }).sort((a, b) => a.line - b.line || a.severity.localeCompare(b.severity) || a.title.localeCompare(b.title));

  return { findings: finalFindings };
}

export function countReviewFindings(findings: ReviewFinding[]): ReviewCounts {
  const bySlideMap = new Map<number | null, number>();
  let errors = 0;
  let warnings = 0;
  let heuristics = 0;
  for (const finding of findings) {
    if (finding.severity === 'error') errors += 1;
    else warnings += 1;
    if (finding.basis === 'heuristic') heuristics += 1;
    bySlideMap.set(finding.slideIndex, (bySlideMap.get(finding.slideIndex) ?? 0) + 1);
  }
  const bySlide = [...bySlideMap.entries()]
    .map(([slideIndex, count]) => ({ slideIndex, count }))
    .sort((a, b) => (a.slideIndex ?? -1) - (b.slideIndex ?? -1));
  return { total: findings.length, errors, warnings, heuristics, bySlide };
}
