export const MAX_LOCAL_THEME_BYTES = 128 * 1024;

export interface ThemeCssScan {
  remoteReferences: string[];
  localAssetReferences: string[];
  forbiddenConstructs: string[];
}

function withoutCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, ' ');
}

function cssUrlTargets(css: string): string[] {
  const targets: string[] = [];
  const pattern = /\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
  for (const match of css.matchAll(pattern)) {
    if (!match[0].toLowerCase().startsWith('url(')) continue;
    targets.push((match[1] ?? match[2] ?? match[3] ?? '').trim());
  }
  return targets;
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
  for (const target of cssUrlTargets(css)) {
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

function hasControlCharacters(value: string): boolean {
  return [...value].some(character => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  });
}

/**
 * Normalize a theme CSS path used in an authoring project. The path is only a
 * location hint for resolving relative url() assets; it is never executed or
 * used as an absolute filesystem path.
 */
export function normalizeThemeSourcePath(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 240 || hasControlCharacters(trimmed)) return null;
  const path = trimmed.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+/g, '/');
  if (!path || path.startsWith('/') || /^[a-z]:/i.test(path) || path.endsWith('/')) return null;
  const segments = path.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..'
    || /[<>:"|?*]/.test(segment) || /[. ]$/.test(segment)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(segment))) return null;
  if (!segments[segments.length - 1]?.toLowerCase().endsWith('.css')) return null;
  return path;
}

/**
 * Resolve one CSS url() target relative to a theme CSS path. Remote URLs,
 * data URLs, fragments and paths that escape the project root return null.
 */
export function resolveThemeAssetPath(themePath: string, reference: string): string | null {
  const normalizedThemePath = normalizeThemeSourcePath(themePath);
  if (!normalizedThemePath) return null;
  const raw = reference.trim();
  if (!raw || raw.startsWith('#') || /^data:/i.test(raw)
    || /^(?:https?:)?\/\//i.test(raw) || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  const pathPart = raw.split(/[?#]/, 1)[0]?.replace(/\\/g, '/');
  if (!pathPart || hasControlCharacters(pathPart)) return null;
  let decoded = pathPart;
  try {
    decoded = decodeURIComponent(pathPart);
  } catch {
    // Keep the literal path for a malformed percent escape.
  }
  if (hasControlCharacters(decoded) || /^[a-z]:/i.test(decoded)) return null;
  const segments = decoded.startsWith('/') ? [] : normalizedThemePath.split('/').slice(0, -1);
  for (const part of decoded.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (segments.length === 0) return null;
      segments.pop();
      continue;
    }
    segments.push(part);
  }
  if (segments.length === 0) return null;
  if (segments.some(segment => !segment || segment === '.' || segment === '..'
    || /[<>:"|?*]/.test(segment) || /[. ]$/.test(segment)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(segment))) return null;
  const resolved = segments.join('/');
  return resolved.length <= 240 ? resolved : null;
}

export interface ThemeAssetReferences {
  paths: string[];
  invalid: string[];
}

/** Collect local CSS url() asset paths resolved relative to the theme file. */
export function collectThemeAssetReferences(css: string, themePath: string): ThemeAssetReferences {
  const normalizedThemePath = normalizeThemeSourcePath(themePath);
  if (!normalizedThemePath) return { paths: [], invalid: [] };
  const paths = new Set<string>();
  const invalid = new Set<string>();
  for (const target of cssUrlTargets(css)) {
    if (!target || target.startsWith('#') || /^data:/i.test(target)) continue;
    if (/^(?:https?:)?\/\//i.test(target) || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const resolved = resolveThemeAssetPath(normalizedThemePath, target);
    if (resolved) paths.add(resolved);
    else invalid.add(target);
  }
  return { paths: [...paths].sort(), invalid: [...invalid].sort() };
}

/**
 * Produce render-only theme CSS with local url() assets replaced by data URLs.
 * Missing asset sets become an inert data URL so a stale theme cannot trigger
 * a same-origin or remote request for a missing project file.
 */
export function rewriteThemeAssetUrls(
  css: string,
  themePath: string,
  dataUrls: ReadonlyMap<string, string>,
): string {
  const normalizedThemePath = normalizeThemeSourcePath(themePath);
  if (!normalizedThemePath) return css;
  const pattern = /\/\*[\s\S]*?\*\/|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi;
  return css.replace(pattern, (match, doubleQuoted, singleQuoted, bare) => {
    if (!match.toLowerCase().startsWith('url(')) return match;
    const target = (doubleQuoted ?? singleQuoted ?? bare ?? '').trim();
    if (!target || target.startsWith('#') || /^data:/i.test(target)) return match;
    if (/^(?:https?:)?\/\//i.test(target) || /^[a-z][a-z0-9+.-]*:/i.test(target)) return match;
    const fragmentIndex = target.indexOf('#');
    const fragment = fragmentIndex >= 0 ? target.slice(fragmentIndex) : '';
    const resolved = resolveThemeAssetPath(normalizedThemePath, target);
    const data = resolved ? dataUrls.get(resolved.toLowerCase()) : undefined;
    return `url("${data ?? 'data:,'}${fragment}")`;
  });
}
