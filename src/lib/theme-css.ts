export const MAX_LOCAL_THEME_BYTES = 128 * 1024;

export interface ThemeCssScan {
  remoteReferences: string[];
  localAssetReferences: string[];
  forbiddenConstructs: string[];
}

function withoutCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

/**
 * Conservative static checks for a self-contained local Marp theme. Marp Core
 * remains the authoritative CSS/theme parser; these checks reject references
 * that would escape the local-first, isolated-theme boundary before parsing.
 */
export function scanThemeCss(css: string): ThemeCssScan {
  const source = withoutCssComments(css);
  const forbidden = new Set<string>();
  const forbiddenPatterns: [RegExp, string][] = [
    [/<\/style/gi, 'a closing </style> tag'],
    [/<script\b/gi, 'a <script> tag'],
    [/javascript\s*:/gi, 'a javascript: URL'],
    [/expression\s*\(/gi, 'CSS expression()'],
    [/(?:^|[;{\s])behavior\s*:/gi, 'the CSS behavior property'],
    [/-moz-binding\s*:/gi, 'the CSS -moz-binding property'],
  ];
  for (const [pattern, label] of forbiddenPatterns) {
    if (pattern.test(source)) forbidden.add(label);
  }

  const remote = new Set<string>();
  const local = new Set<string>();
  const urlPattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
  for (const match of source.matchAll(urlPattern)) {
    const target = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (!target || target.startsWith('#') || /^data:/i.test(target)) continue;
    if (/^(?:https?:)?\/\//i.test(target) || /^[a-z][a-z0-9+.-]*:/i.test(target)) {
      remote.add(target);
    } else {
      local.add(target);
    }
  }

  return {
    remoteReferences: [...remote],
    localAssetReferences: [...local],
    forbiddenConstructs: [...forbidden],
  };
}
