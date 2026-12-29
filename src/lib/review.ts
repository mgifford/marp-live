import { parseDocument } from 'yaml';
import { findFrontMatter } from './metadata';
import type { DeckHeading, DeckOutline, DeckToken } from './deck';

export type ReviewRuleId =
  | 'front-matter'
  | 'document-language'
  | 'image-alt'
  | 'image-alt-quality'
  | 'heading-level'
  | 'link-text'
  | 'diagram-description'
  | 'notes-only'
  | 'plain-language'
  | 'contrast';

export type ReviewSeverity = 'error' | 'warning';
export type ReviewBasis = 'detected' | 'heuristic';
export type ReviewRepairKind = 'heading-level' | 'link-text' | 'image-alt' | 'plain-language';

/** A source-range proposal that the app must preview and explicitly accept. */
export interface ReviewRepair {
  kind: ReviewRepairKind;
  label: string;
  description: string;
  start: number;
  end: number;
  replacement: string;
  editable?: boolean;
  inputLabel?: string;
  inputPlaceholder?: string;
  inputHelp?: string;
}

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
  /** Optional, explicit source edit. Never applied by the engine. */
  repair?: ReviewRepair;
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

const GENERIC_ALT_TEXT = new Set([
  'image', 'photo', 'picture', 'pic', 'graphic', 'diagram', 'chart', 'screenshot',
  'screen shot', 'icon', 'logo', 'illustration', 'figure', 'untitled', 'image here',
  'photo here', 'picture here',
]);

const PLAIN_LANGUAGE_PHRASES: { pattern: RegExp; replacement: string }[] = [
  { pattern: /\bin order to\b/gi, replacement: 'to' },
  { pattern: /\bdue to the fact that\b/gi, replacement: 'because' },
  { pattern: /\bat this point in time\b/gi, replacement: 'now' },
  { pattern: /\bat the present time\b/gi, replacement: 'now' },
  { pattern: /\bin the event that\b/gi, replacement: 'if' },
  { pattern: /\bhas the ability to\b/gi, replacement: 'can' },
  { pattern: /\bmake a decision\b/gi, replacement: 'decide' },
  { pattern: /\ba large number of\b/gi, replacement: 'many' },
  { pattern: /\bprior to\b/gi, replacement: 'before' },
  { pattern: /\bin spite of the fact that\b/gi, replacement: 'although' },
  { pattern: /\bwith regard to\b/gi, replacement: 'about' },
  { pattern: /\bfor the purpose of\b/gi, replacement: 'for' },
  { pattern: /\butilize\b/gi, replacement: 'use' },
];

function short(value: string, max = 90): string {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length > max ? `${normalized.slice(0, max - 1)}…` : normalized;
}

function escapeMarkdownLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

/** Turn input in a repair dialog into a Markdown-safe inline label. */
export function reviewRepairReplacement(repair: ReviewRepair, input = ''): string {
  const raw = (repair.editable ? input : repair.replacement).trim();
  if (!raw) return '';
  return repair.kind === 'link-text' || repair.kind === 'image-alt'
    ? escapeMarkdownLabel(raw)
    : raw;
}

/** Apply a finding's prepared source range with a possibly edited replacement. */
export function reviewRepairCandidate(markdown: string, repair: ReviewRepair, input = ''): string | null {
  const replacement = reviewRepairReplacement(repair, input);
  if (!replacement) return null;
  if (repair.start < 0 || repair.end < repair.start || repair.end > markdown.length) return null;
  return `${markdown.slice(0, repair.start)}${replacement}${markdown.slice(repair.end)}`;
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

function genericAltReason(alt: string, src: string): string {
  const normalized = alt.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!normalized) return '';
  if (GENERIC_ALT_TEXT.has(normalized)) {
    return `The alt text “${short(alt, 45)}” names only a generic type. It does not tell a listener what this particular image contributes.`;
  }
  if (/\.(?:png|jpe?g|gif|webp|svg|avif)$/i.test(normalized)) {
    return `The alt text “${short(alt, 45)}” looks like a filename rather than a description.`;
  }
  try {
    const path = new URL(src, 'https://example.invalid').pathname;
    const stem = decodeURIComponent(path.split('/').filter(Boolean).pop() ?? '')
      .replace(/\.[^.]+$/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (stem && normalized === stem) {
      return `The alt text “${short(alt, 45)}” repeats the image filename rather than describing its contribution.`;
    }
  } catch {
    // A malformed URL just gets no filename comparison.
  }
  return '';
}

function suggestionFromHref(href: string): string {
  if (!href || /^(?:mailto|tel|data|javascript):/i.test(href)) return '';
  try {
    const url = new URL(href, 'https://example.invalid');
    const path = decodeURIComponent(url.pathname).replace(/\/+$/, '');
    const last = path.split('/').filter(Boolean).pop() ?? '';
    const text = last.replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[-_]+/g, ' ').trim();
    if (text && text.toLowerCase() !== 'index') return `Read the ${text}`;
    if (url.hostname && url.hostname !== 'example.invalid') return `Visit ${url.hostname}`;
  } catch {
    // Leave the author to supply a destination-specific phrase.
  }
  return '';
}

function matchReplacementCase(original: string, replacement: string): string {
  const firstLetter = original.match(/[A-Za-z]/)?.[0];
  if (firstLetter && firstLetter === firstLetter.toUpperCase() && firstLetter !== firstLetter.toLowerCase()) {
    return replacement[0]?.toUpperCase() + replacement.slice(1);
  }
  return replacement;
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
  const lineStarts: number[] = [0];
  for (let index = 0; index < markdown.length; index += 1) {
    if (markdown[index] === '\n') lineStarts.push(index + 1);
  }
  const lineStart = (line: number): number => lineStarts[Math.min(Math.max(0, line), lineStarts.length - 1)] ?? 0;
  const sourceForInline = (token: DeckToken): { start: number; text: string } | null => {
    if (!token.map) return null;
    const start = lineStarts[token.map[0]] ?? 0;
    const end = token.map[1] !== undefined ? lineStarts[token.map[1]] ?? markdown.length : markdown.length;
    return { start, text: markdown.slice(start, end) };
  };
  const uniqueOccurrence = (haystack: string, needle: string, caseInsensitive = false): number => {
    if (!needle) return -1;
    const hay = caseInsensitive ? haystack.toLowerCase() : haystack;
    const target = caseInsensitive ? needle.toLowerCase() : needle;
    const first = hay.indexOf(target);
    if (first < 0) return -1;
    return hay.indexOf(target, first + target.length) === -1 ? first : -1;
  };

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
      repair?: ReviewRepair;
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
      ...(options.repair ? { repair: options.repair } : {}),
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

  let previousHeading: DeckHeading | null = null;
  for (let slideIndex = 0; slideIndex < slideTokens.length; slideIndex += 1) {
    const tokens = slideTokens[slideIndex] ?? [];
    const slide = deck.slides[slideIndex];

    for (const heading of slide?.headings ?? []) {
      const headingStart = lineStart(heading.line);
      const headingLineEnd = markdown.indexOf('\n', headingStart);
      const headingLine = markdown.slice(headingStart, headingLineEnd === -1 ? markdown.length : headingLineEnd);
      const marker = /^(\s{0,3})(#{1,6})(?=\s|$)/.exec(headingLine);
      const headingRepair = (desiredLevel: number, description: string): ReviewRepair | undefined => marker && desiredLevel < heading.level
        ? {
          kind: 'heading-level',
          label: `Change this heading from H${heading.level} to H${desiredLevel}`,
          description,
          start: headingStart + marker[1].length,
          end: headingStart + marker[1].length + marker[2].length,
          replacement: '#'.repeat(desiredLevel),
        }
        : undefined;
      if (!previousHeading && heading.level !== 1) {
        const repair = headingRepair(1, 'This changes only the leading hashes on this heading so the deck outline starts at H1.');
        add('heading-level', {
          severity: 'warning',
          basis: 'heuristic',
          slideIndex,
          line: heading.line,
          title: `First heading is H${heading.level} instead of H1`,
          why: `This is the first heading in the deck. Starting the outline at H${heading.level} can make it look like a parent heading is missing when someone navigates by heading. A top-level H1 is a general best practice, not an absolute WCAG requirement; use judgment.`,
          suggestion: `Change this heading from H${heading.level} to H1, or add an H1 heading before it if this heading is meant to be a subsection.`,
          context: `heading-first:${heading.level}:${heading.text}`,
          ...(repair ? { repair } : {}),
        });
      } else if (previousHeading && heading.level > previousHeading.level + 1) {
        const desiredLevel = Math.min(6, previousHeading.level + 1);
        const repair = headingRepair(desiredLevel, 'This changes only the leading hashes on this heading so the outline no longer skips a level.');
        add('heading-level', {
          severity: 'warning',
          basis: 'heuristic',
          slideIndex,
          line: heading.line,
          title: `Heading jumps from H${previousHeading.level} to H${heading.level}`,
          why: `“${short(heading.text)}” follows “${short(previousHeading.text)}” two or more heading levels deeper. Screen-reader heading navigation and the document outline may feel like a level was skipped; this can also be intentional.`,
          suggestion: `Use an intermediate heading level, or make this an H${desiredLevel} heading if it is subordinate to “${short(previousHeading.text, 50)}”.`,
          context: `heading:${previousHeading.level}:${previousHeading.text}>${heading.level}:${heading.text}`,
          ...(repair ? { repair } : {}),
        });
      }
      previousHeading = heading;
    }

    let hasVisibleContent = false;
    for (const token of tokens) {
      if (token.type === 'fence' && /^mermaid(?:\s|$)/i.test((token.info ?? '').trim())) {
        const content = token.content ?? '';
        const missingTitle = !/^\s*accTitle\s*:/mi.test(content);
        const missingDescription = !/^\s*accDescr\s*:/mi.test(content);
        if (missingTitle || missingDescription) {
          const labels = missingTitle && missingDescription
            ? 'an accessible title (accTitle) and description (accDescr)'
            : missingTitle ? 'an accessible title (accTitle)' : 'an accessible description (accDescr)';
          add('diagram-description', {
            severity: 'warning',
            basis: 'detected',
            slideIndex,
            line: token.map?.[0] ?? slide?.startLine ?? 0,
            title: `Mermaid diagram is missing ${labels}`,
            why: 'Mermaid turns accTitle and accDescr into the rendered image name. Without them this app falls back to the raw diagram code or a generic image name, which is not a useful description for a screen-reader user.',
            suggestion: 'Inside the mermaid fence add plain accTitle: … and accDescr: … lines (not comments). Describe what the diagram shows, not its visual style.',
            context: `mermaid:${missingTitle ? 't' : ''}${missingDescription ? 'd' : ''}:${content}`,
          });
        }
        hasVisibleContent = true;
        continue;
      }
      if (token.type !== 'inline' || !token.children) continue;
      if ((token.content ?? '').trim()) hasVisibleContent = true;
      const line = token.map?.[0] ?? slide?.startLine ?? 0;
      const inlineSource = sourceForInline(token);
      for (let index = 0; index < token.children.length; index += 1) {
        const child = token.children[index];
        if (child.type === 'image') {
          const alt = attr(child, 'alt');
          if (isExplicitlyDecorativeAlt(alt)) continue;
          const src = attr(child, 'src');
          if (!alt.trim()) {
            let repair: ReviewRepair | undefined;
            if (inlineSource) {
              const needle = `![](${src})`;
              const found = uniqueOccurrence(inlineSource.text, needle);
              if (found >= 0) {
                const start = inlineSource.start + found + 2;
                repair = {
                  kind: 'image-alt',
                  label: 'Add image alt text',
                  description: 'This fills the empty alt text between the brackets. Enter the information a listener should receive; do not just repeat the filename.',
                  start,
                  end: start,
                  replacement: '',
                  editable: true,
                  inputLabel: 'Image alt text',
                  inputPlaceholder: 'Describe what this image contributes',
                  inputHelp: 'Write what a listener needs to know that the image conveys. If it is decorative, cancel and use the explicit decorative alt convention instead.',
                };
              }
            }
            add('image-alt', {
              severity: 'warning',
              basis: 'detected',
              slideIndex,
              line,
              title: 'Image has no text alternative',
              why: `The image${src ? ` at “${short(src, 70)}”` : ''} has no alt text. Assistive technology cannot tell whether it is informative or decorative; alt text presence alone would not prove it is useful.`,
              suggestion: 'Add alt text that explains what the image contributes. If it is purely decorative, write ![decorative](…) (or ![decorative: reason](…)).',
              context: `image:${src}:`,
              ...(repair ? { repair } : {}),
            });
          } else {
            const reason = genericAltReason(alt, src);
            if (reason) {
              add('image-alt-quality', {
                severity: 'warning',
                basis: 'heuristic',
                slideIndex,
                line,
                title: 'Image alt text may be too generic',
                why: `${reason} A present alt value is not proof that it is useful.`,
                suggestion: 'Describe the specific content or function the image contributes. If it is purely decorative, mark it ![decorative] (or explain why) instead.',
                context: `alt-quality:${src}:${alt}`,
              });
            }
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
          const candidate = suggestionFromHref(href);
          let repair: ReviewRepair | undefined;
          if (inlineSource && candidate) {
            const rawText = text.trim();
            const found = uniqueOccurrence(inlineSource.text, `[${rawText}](${href})`);
            if (found >= 0) {
              const start = inlineSource.start + found + 1;
              repair = {
                kind: 'link-text',
                label: 'Replace the generic link text',
                description: 'The editable text replaces only the words inside the link brackets. Destination and surrounding Markdown are unchanged.',
                start,
                end: start + rawText.length,
                replacement: candidate,
                editable: true,
                inputLabel: 'Link text',
                inputPlaceholder: 'Name the destination or action',
                inputHelp: 'Keep the words concise and specific. The proposal comes only from the URL; change it if the page title or purpose is clearer.',
              };
            }
          }
          add('link-text', {
            severity: 'warning',
            basis: 'heuristic',
            slideIndex,
            line,
            title: `Link text “${short(text.trim(), 50)}” is generic`,
            why: 'Link text is often read out of context by screen-reader users browsing a list of links. A generic phrase does not identify the destination or action.',
            suggestion: `Name the destination or action, for example “${short(href ? 'Read the ' + href.replace(/^https?:\/\//, '').replace(/\/$/, '') : 'Read the accessibility guide', 65)}” or the page title.`,
            context: `link:${href}:${normalized}`,
            ...(repair ? { repair } : {}),
          });
        }
        index = cursor;
      }

      for (const child of token.children) {
        if (child.type !== 'text' || !child.content) continue;
        for (const phrase of PLAIN_LANGUAGE_PHRASES) {
          const regex = new RegExp(phrase.pattern.source, 'gi');
          const matches = [...child.content.matchAll(regex)];
          for (const match of matches) {
            const original = match[0];
            const candidate = matchReplacementCase(original, phrase.replacement);
            let repair: ReviewRepair | undefined;
            const found = inlineSource ? uniqueOccurrence(inlineSource.text, original, true) : -1;
            if (inlineSource && found >= 0) {
              repair = {
                kind: 'plain-language',
                label: `Use “${candidate}” instead of “${original}”`,
                description: 'This shortens the phrase in place. Review the surrounding sentence to make sure the meaning is unchanged.',
                start: inlineSource.start + found,
                end: inlineSource.start + found + original.length,
                replacement: candidate,
              };
            }
            add('plain-language', {
              severity: 'warning',
              basis: 'heuristic',
              slideIndex,
              line,
              title: `Could “${original}” be simpler?`,
              why: 'A plain-language phrase list can reduce reading effort, but wording depends on context and voice. This is an optional style heuristic, not an accessibility error.',
              suggestion: `Consider “${candidate}” if it keeps your meaning. The list is local, deterministic and does not use AI or a network.`,
              context: `plain:${original}:${match.index}`,
              ...(repair ? { repair } : {}),
            });
          }
        }
      }
    }

    if (!hasVisibleContent && (slide?.notes.some(note => note.trim()) ?? false)) {
      add('notes-only', {
        severity: 'warning',
        basis: 'heuristic',
        slideIndex,
        line: slide?.startLine ?? 0,
        title: 'Slide has speaker notes but no visible content',
        why: 'The audience would see a blank slide while the speaker notes may contain essential detail. This can be intentional (a pause or break), so it needs human judgment.',
        suggestion: 'Move necessary content onto the slide, or confirm that the blank slide is intentional and that the notes are only presenter support.',
        context: `notes-only:${(slide?.notes ?? []).join('|')}`,
      });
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
